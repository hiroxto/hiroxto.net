/**
 * 改札外乗換検索で使う、発着駅と検索条件に合わせて縮約した路線網。
 *
 * 駅を頂点、乗車区間と異駅名間の徒歩乗換を辺とする無向の多重グラフとして表す。並行する路線の辺はまとめない。
 * 経路に使えない徒歩乗換と、片道経路で通り抜けられない駅を除き、乗換のない途中駅は前後の乗車区間につなげる。
 * 辺の並び順は経路の結果には影響しないが、前線を使う探索の状態数を左右する。
 */
import { CROSS_STATION_TRANSFERS, type CrossStationTransfer, type StationId } from '@/lib/tokyometro-core/data';
import { lineGraphs, transferStationIds } from '@/lib/tokyometro-core/network';
import type { RideStep } from '@/lib/tokyometro-core/types';

/** 同一路線に乗り続ける区間。ridesはstationIds[0]からstationIds[1]の向きに並べる。 */
export type RideEdge = {
  kind: 'ride';
  stationIds: readonly [StationId, StationId];
  lineId: RideStep['lineId'];
  rides: readonly RideStep[];
  /** 区間の実乗車距離。単位は0.1km。 */
  distanceTenths: number;
};

/** 異駅名間の徒歩乗換。 */
export type WalkEdge = {
  kind: 'walk';
  stationIds: readonly [StationId, StationId];
  connection: CrossStationTransfer;
};

export type RouteEdge = RideEdge | WalkEdge;

/** 乗車記録の向きを逆にする。 */
export function reverseRides(rides: readonly RideStep[]): RideStep[] {
  return rides.map((ride) => ({ ...ride, fromStationId: ride.toStationId, toStationId: ride.fromStationId })).reverse();
}

/** 辺の両端のうち、stationIdではない方の駅を返す。 */
export function getOppositeStation(edge: RouteEdge, stationId: StationId): StationId {
  return edge.stationIds[0] === stationId ? edge.stationIds[1] : edge.stationIds[0];
}

/** 駅から、その駅を端に持つ辺を引く対応表。 */
type Adjacency = Map<StationId, Set<RouteEdge>>;

function addEdge(adjacency: Adjacency, edge: RouteEdge): void {
  for (const stationId of edge.stationIds) {
    const edges = adjacency.get(stationId);
    if (edges == null) adjacency.set(stationId, new Set([edge]));
    else edges.add(edge);
  }
}

function removeEdge(adjacency: Adjacency, edge: RouteEdge): void {
  for (const stationId of edge.stationIds) adjacency.get(stationId)?.delete(edge);
}

/** stationIdを端に持つ乗車区間を、stationIdから出る向きの乗車記録で返す。 */
function getRidesFrom(edge: RideEdge, stationId: StationId): readonly RideStep[] {
  return edge.stationIds[0] === stationId ? edge.rides : reverseRides(edge.rides);
}

/**
 * 隣接駅が1駅以下の駅を除き、乗換できない途中駅を前後の乗車区間につなげる。発着駅は残す。
 * 隣接駅が1駅だけの駅は、並行する路線があっても、同じ駅を再訪せずに通り抜けられない。
 */
function contractStations(adjacency: Adjacency, terminalStationIds: ReadonlySet<StationId>): void {
  const pendingStationIds = [...adjacency.keys()];

  for (let stationId = pendingStationIds.pop(); stationId != null; stationId = pendingStationIds.pop()) {
    const edges = [...(adjacency.get(stationId) ?? [])];
    if (terminalStationIds.has(stationId) || edges.length === 0) continue;

    const neighborIds = new Set(edges.map((edge) => getOppositeStation(edge, stationId)));
    if (neighborIds.size === 1) {
      for (const edge of edges) removeEdge(adjacency, edge);
      pendingStationIds.push(...neighborIds);
      continue;
    }

    const [first, second] = edges;
    if (
      edges.length === 2 &&
      !transferStationIds.has(stationId) &&
      first.kind === 'ride' &&
      second.kind === 'ride' &&
      first.lineId === second.lineId
    ) {
      removeEdge(adjacency, first);
      removeEdge(adjacency, second);
      addEdge(adjacency, {
        kind: 'ride',
        stationIds: [getOppositeStation(first, stationId), getOppositeStation(second, stationId)],
        lineId: first.lineId,
        rides: [...reverseRides(getRidesFrom(first, stationId)), ...getRidesFrom(second, stationId)],
        distanceTenths: first.distanceTenths + second.distanceTenths,
      });
      pendingStationIds.push(...neighborIds);
    }
  }
}

/** 前線の駅が1駅増えたときに、探索の状態数が増える倍率の見積もり。辺の並び順の比較だけに使う。 */
const ESTIMATED_STATE_GROWTH = 4;

type EdgeOrder = {
  edges: RouteEdge[];
  /** 探索の状態数の見積もり。同じ路線網の並び順どうしの比較に使う。 */
  estimatedStateCount: number;
};

/**
 * 処理済みの辺と未処理の辺の両方に接する駅（前線）が少なくなるように、開始駅とつながる辺を並べる。
 * 前線の駅のうち、残りの辺を処理したときに前線へ加わる駅が最も少ない駅から順に処理する。
 */
function orderEdgesFrom(adjacency: Adjacency, startStationId: StationId): EdgeOrder {
  const remaining = new Map([...adjacency].map(([stationId, edges]) => [stationId, new Set(edges)]));
  const frontier = new Set<StationId>();
  const edges: RouteEdge[] = [];
  let estimatedStateCount = 0;
  let currentStationId: StationId | null = startStationId;

  while (currentStationId != null) {
    const stationId: StationId = currentStationId;
    // 前線の駅どうしを結ぶ辺を先に処理し、駅が前線に残る期間を短くする
    const stationEdges = [...(remaining.get(stationId) ?? [])].sort(
      (first, second) =>
        Number(frontier.has(getOppositeStation(second, stationId))) -
        Number(frontier.has(getOppositeStation(first, stationId))),
    );
    for (const edge of stationEdges) {
      edges.push(edge);
      removeEdge(remaining, edge);
      for (const endStationId of edge.stationIds) {
        if (remaining.get(endStationId)?.size === 0) frontier.delete(endStationId);
        else frontier.add(endStationId);
      }
      estimatedStateCount += ESTIMATED_STATE_GROWTH ** frontier.size;
    }

    currentStationId = null;
    let minimumNewStationCount = Number.POSITIVE_INFINITY;
    for (const candidateId of frontier) {
      const newStationIds = new Set(
        [...(remaining.get(candidateId) ?? [])]
          .map((edge) => getOppositeStation(edge, candidateId))
          .filter((neighborId) => !frontier.has(neighborId)),
      );
      if (newStationIds.size < minimumNewStationCount) {
        minimumNewStationCount = newStationIds.size;
        currentStationId = candidateId;
      }
    }
  }

  return { edges, estimatedStateCount };
}

/** 発駅とつながる駅をそれぞれ開始駅にして辺を並べ、状態数の見積もりが最も少ない並び順を返す。 */
function orderEdges(adjacency: Adjacency, originStationId: StationId): RouteEdge[] {
  let best = orderEdgesFrom(adjacency, originStationId);
  for (const stationId of new Set(best.edges.flatMap((edge) => edge.stationIds))) {
    const order = orderEdgesFrom(adjacency, stationId);
    if (order.estimatedStateCount < best.estimatedStateCount) best = order;
  }
  return best.edges;
}

/**
 * 発着駅の間の経路に使える辺を、探索で処理する順に並べて返す。
 * canUseWalkは、検索条件で徒歩乗換を使えるかを判定する。発着駅は乗車で出入りするため、その徒歩乗換は常に除く。
 * 発駅とつながらない辺は返さない。
 */
export function createRouteEdges(
  originStationId: StationId,
  destinationStationId: StationId,
  canUseWalk: (connection: CrossStationTransfer) => boolean,
): RouteEdge[] {
  const terminalStationIds = new Set([originStationId, destinationStationId]);
  const adjacency: Adjacency = new Map();

  for (const [lineId, lineGraph] of lineGraphs) {
    for (const [stationId, neighbors] of lineGraph) {
      for (const { stationId: neighborId, distanceTenths } of neighbors) {
        // 路線グラフは双方向に接続を持つため、片方の向きだけを辺にする
        if (stationId > neighborId) continue;
        addEdge(adjacency, {
          kind: 'ride',
          stationIds: [stationId, neighborId],
          lineId,
          rides: [{ kind: 'ride', fromStationId: stationId, toStationId: neighborId, lineId, distanceTenths }],
          distanceTenths,
        });
      }
    }
  }
  for (const connection of CROSS_STATION_TRANSFERS) {
    const stationIds = [connection.fromStationId, connection.toStationId] as const;
    if (stationIds.some((stationId) => terminalStationIds.has(stationId)) || !canUseWalk(connection)) continue;
    addEdge(adjacency, { kind: 'walk', stationIds, connection });
  }

  contractStations(adjacency, terminalStationIds);
  return orderEdges(adjacency, originStationId);
}
