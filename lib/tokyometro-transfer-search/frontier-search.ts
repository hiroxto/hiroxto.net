/**
 * 前線を使う動的計画法（フロンティア法）で、評価の良い片道経路を厳密に列挙する。
 *
 * 辺を1本ずつ「使う」「使わない」に分け、処理済みの辺と未処理の辺の両方に接する駅（前線）の接続状態だけを記録する。
 * 経路の評価は、使う辺と、各駅で前後につながる2本の辺の組だけで決まる。
 * 前線の接続状態が同じなら以後に選べる辺と評価も同じになるため、途中までの選び方は状態ごとに1つにまとめる。
 *
 * 1. 前線の各駅を、未訪問・通過済み・経路の断片の端のいずれかで表す。
 *    断片の端には、反対側の端（前線の駅、発駅、着駅のいずれか）と、その駅で最後に使った辺の種類を記録する。
 * 2. 状態ごとに最小の評価値を求める。最小でない経路も復元できるように、1つ前の状態からの遷移はすべて残す。
 * 3. 発駅側と着駅側の断片がつながり、ほかの断片が残らないときに経路が完成する。
 * 4. 完成した経路から遷移を逆にたどる。前の状態までの最小の評価値を使い、評価値の小さい経路から順に復元する。
 *
 * 評価値は、改札外乗換の多い順、改札内乗換の少ない順、実乗車距離の短い順を1つの数値にまとめたものとする。
 */
import {
  CROSS_STATION_TRANSFERS,
  type CrossStationTransfer,
  type LineId,
  type StationId,
  type TransferType,
} from '@/lib/tokyometro-core/data';
import { createMinHeap } from '@/lib/tokyometro-core/min-heap';
import { lineGraphs } from '@/lib/tokyometro-core/network';
import type { RouteEdge } from './route-graph';

/** 改札内乗換1回分の評価値。全路線の実乗車距離の合計より大きい。 */
const INSIDE_TRANSFER_COST = 1e5;
/** 改札外乗換1回分の評価値の大きさ。全駅で改札内乗換した場合の評価値より大きい。 */
const OUTSIDE_TRANSFER_COST = 1e9;

const lineIds: readonly LineId[] = [...lineGraphs.keys()];
const connections: readonly CrossStationTransfer[] = CROSS_STATION_TRANSFERS;
/** 駅で最後に使った辺の種類の番号。lineIdsの位置、connectionsの位置、発着駅の順に割り当てる。 */
const TERMINAL_LABEL = lineIds.length + connections.length;
const LABEL_COUNT = TERMINAL_LABEL + 1;

for (const { fromStationId, toStationId, linePairs } of connections) {
  const fromLineIds = new Set(linePairs.map(([lineId]) => lineId));
  const toLineIds = new Set(linePairs.map(([, lineId]) => lineId));
  const pairKeys = new Set(linePairs.map((pair) => pair.join(':')));
  // 徒歩乗換の前後の路線を駅ごとに独立して判定するため、両駅の路線の全組合せで乗換できる必要がある
  if (pairKeys.size !== fromLineIds.size * toLineIds.size) {
    throw new Error(`異駅名乗換の路線の組合せが不足しています: ${fromStationId}:${toStationId}`);
  }
}

/** 前線の駅の状態。2以上は断片の端を表す。 */
const UNVISITED = 0;
const PASSED = 1;
const FRAGMENT_END_OFFSET = 2;
/** 断片の反対側の端。2以上は前線の駅の位置を表す。 */
const ORIGIN_END = 0;
const DESTINATION_END = 1;
const FRONTIER_END_OFFSET = 2;

function encodeFragmentEnd(oppositeEnd: number, label: number): number {
  return FRAGMENT_END_OFFSET + oppositeEnd * LABEL_COUNT + label;
}
function getOppositeEnd(code: number): number {
  return Math.floor((code - FRAGMENT_END_OFFSET) / LABEL_COUNT);
}
function getLabel(code: number): number {
  return (code - FRAGMENT_END_OFFSET) % LABEL_COUNT;
}

function getEdgeLabel(edge: RouteEdge): number {
  return edge.kind === 'ride' ? lineIds.indexOf(edge.lineId) : lineIds.length + connections.indexOf(edge.connection);
}

/** 駅で前後の辺をつなぐ方法。乗換しない場合と、徒歩乗換の両端ではnullとする。 */
type Junction = TransferType | null;

/** 経路に使う辺と、その辺を使った時点で決まった両端での同駅の乗換。 */
export type EdgeChoice = {
  edge: RouteEdge;
  junctions: readonly [Junction, Junction];
};

type State = {
  /** 前線の位置ごとの駅の状態を並べた文字列。 */
  codes: string;
  /** 使用済みの改札外乗換回数。回数の上限を状態で管理しない場合は0。 */
  outsideTransferCount: number;
  /** この状態に至る選び方の最小の評価値。 */
  cost: number;
  transitions: Transition[];
};

type Transition = {
  previous: State;
  /** 使った辺。使わない場合はnull。 */
  choice: EdgeChoice | null;
  cost: number;
};

/** 復元中の経路。stateより後に使う辺をnextの順にたどれる。 */
type PartialRoute = {
  state: State;
  /** stateより後の辺の評価値。 */
  remainingCost: number;
  /** 経路全体の評価値の下限。 */
  totalCost: number;
  choice: EdgeChoice | null;
  next: PartialRoute | null;
};

export type FrontierSearchConditions = {
  originStationId: StationId;
  destinationStationId: StationId;
  /** 同じ駅で異なる路線に乗り換える方法のうち、検索条件で使えるものを返す。 */
  getSameStationTransferTypes: (stationId: StationId, fromLineId: LineId, toLineId: LineId) => readonly TransferType[];
  /** 必ず同駅の改札外乗換をする駅。 */
  requiredStationIds: ReadonlySet<StationId>;
  /** 必ず使う辺か。 */
  isRequiredEdge: (edge: RouteEdge) => boolean;
  /** 改札外乗換回数の上限。上限を超える経路がないと分かっている場合はnull。 */
  maximumOutsideTransferCount: number | null;
  /** 列挙する経路数。最後の経路と評価値が同じ経路は、この数を超えてもすべて列挙する。 */
  limit: number;
  /** performance.nowと同じ時刻基準の終了期限。 */
  deadline: number;
};

/** 評価値の小さい順に並べた経路と、列挙を終えたか。経路は使う辺の一覧で表し、辺は経路順に並ばない。 */
export type FrontierSearchResult = {
  routes: EdgeChoice[][];
  complete: boolean;
};

/** 評価値に含まれる改札外乗換回数を返す。改札内乗換と距離の合計は1回分に満たないため、切り上げると回数になる。 */
function getOutsideTransferCount(cost: number): number {
  return Math.ceil(-cost / OUTSIDE_TRANSFER_COST);
}

function getTransferCost(type: TransferType): number {
  return type === 'outside' ? -OUTSIDE_TRANSFER_COST : INSIDE_TRANSFER_COST;
}

function getEdgeCost(edge: RouteEdge): number {
  return edge.kind === 'ride' ? edge.distanceTenths : getTransferCost(edge.connection.type);
}

/**
 * 改札外乗換を1回以上含む経路のうち、改札外乗換回数が最多のものを評価値の小さい順に列挙する。
 * 期限に達した場合は、それまでに列挙した経路をcompleteをfalseにして返す。
 */
export function searchFrontier(
  edges: readonly RouteEdge[],
  {
    originStationId,
    destinationStationId,
    getSameStationTransferTypes,
    requiredStationIds,
    isRequiredEdge,
    maximumOutsideTransferCount,
    limit,
    deadline,
  }: FrontierSearchConditions,
): FrontierSearchResult {
  const firstEdgeIndexes = new Map<StationId, number>();
  const lastEdgeIndexes = new Map<StationId, number>();
  // この位置より前では、必須の駅か辺が未処理で残るため経路を完成できない
  let firstClosableIndex = 0;
  for (const [index, edge] of edges.entries()) {
    if (isRequiredEdge(edge)) firstClosableIndex = index;
    for (const stationId of edge.stationIds) {
      if (!firstEdgeIndexes.has(stationId)) {
        firstEdgeIndexes.set(stationId, index);
        if (requiredStationIds.has(stationId)) firstClosableIndex = index;
      }
      lastEdgeIndexes.set(stationId, index);
    }
  }

  const junctionCache = new Map<string, readonly Junction[]>();

  /** 駅で2種類の辺をつなぐ方法をすべて返す。つなげない場合は空配列。 */
  function getJunctions(stationId: StationId, firstLabel: number, secondLabel: number): readonly Junction[] {
    const cacheKey = `${stationId}:${firstLabel}:${secondLabel}`;
    const cached = junctionCache.get(cacheKey);
    if (cached != null) return cached;

    let junctions: readonly Junction[];
    const lineLabel = Math.min(firstLabel, secondLabel);
    const otherLabel = Math.max(firstLabel, secondLabel);
    if (lineLabel >= lineIds.length) {
      // 乗換だけの連続移動と、発着駅での徒歩乗換はできない
      junctions = [];
    } else if (otherLabel < lineIds.length) {
      junctions =
        firstLabel === secondLabel
          ? [null]
          : getSameStationTransferTypes(stationId, lineIds[firstLabel], lineIds[secondLabel]);
    } else if (otherLabel === TERMINAL_LABEL) {
      junctions = [null];
    } else {
      const { fromStationId, linePairs } = connections[otherLabel - lineIds.length];
      const side = stationId === fromStationId ? 0 : 1;
      junctions = linePairs.some((pair) => pair[side] === lineIds[lineLabel]) ? [null] : [];
    }
    if (requiredStationIds.has(stationId)) junctions = junctions.filter((junction) => junction === 'outside');
    junctionCache.set(cacheKey, junctions);
    return junctions;
  }

  /** 前線の位置から駅を引く配列。空いている位置はnull。 */
  const frontier: (StationId | null)[] = [];

  /** 駅の前線での位置を返す。前線になければ空いている位置に加える。 */
  function getFrontierPosition(stationId: StationId): number {
    const current = frontier.indexOf(stationId);
    if (current >= 0) return current;
    const vacant = frontier.indexOf(null);
    const position = vacant >= 0 ? vacant : frontier.length;
    frontier[position] = stationId;
    return position;
  }

  let states: State[] = [{ codes: '', outsideTransferCount: 0, cost: 0, transitions: [] }];
  const partialRoutes = createMinHeap<PartialRoute>((first, second) => first.totalCost - second.totalCost);

  for (const [edgeIndex, edge] of edges.entries()) {
    if (performance.now() >= deadline) return { routes: [], complete: false };

    const [firstStationId, secondStationId] = edge.stationIds;
    const positions = edge.stationIds.map(getFrontierPosition);
    const [firstPosition, secondPosition] = positions;
    const enteringPositions = positions.filter((_, side) => firstEdgeIndexes.get(edge.stationIds[side]) === edgeIndex);
    const leavingPositions = positions.filter((_, side) => lastEdgeIndexes.get(edge.stationIds[side]) === edgeIndex);
    const edgeLabel = getEdgeLabel(edge);
    const edgeCost = getEdgeCost(edge);
    const required = isRequiredEdge(edge);
    const nextStates = new Map<string, State>();

    /** 前線から外れる駅を確定し、遷移先の状態に加える。 */
    function addTransition(previous: State, codes: number[], choice: EdgeChoice | null, cost: number): void {
      for (const position of leavingPositions) {
        // 断片の端で終わる駅と、訪問していない必須駅を残す選び方は、経路として完成しない
        if (codes[position] >= FRAGMENT_END_OFFSET) return;
        if (codes[position] === UNVISITED && requiredStationIds.has(frontier[position] as StationId)) return;
        codes[position] = UNVISITED;
      }
      let outsideTransferCount = 0;
      if (maximumOutsideTransferCount != null) {
        outsideTransferCount = previous.outsideTransferCount + getOutsideTransferCount(cost);
        if (outsideTransferCount > maximumOutsideTransferCount) return;
      }
      const codesKey = String.fromCharCode(...codes);
      const key = `${codesKey}${outsideTransferCount}`;
      const totalCost = previous.cost + cost;
      const state = nextStates.get(key);
      if (state == null) {
        nextStates.set(key, {
          codes: codesKey,
          outsideTransferCount,
          cost: totalCost,
          transitions: [{ previous, choice, cost }],
        });
      } else {
        state.cost = Math.min(state.cost, totalCost);
        state.transitions.push({ previous, choice, cost });
      }
    }

    for (const state of states) {
      const codes = Array.from(frontier, (_, position) =>
        position < state.codes.length ? state.codes.charCodeAt(position) : UNVISITED,
      );
      for (const position of enteringPositions) {
        if (frontier[position] === originStationId) codes[position] = encodeFragmentEnd(ORIGIN_END, TERMINAL_LABEL);
        if (frontier[position] === destinationStationId) {
          codes[position] = encodeFragmentEnd(DESTINATION_END, TERMINAL_LABEL);
        }
      }
      if (!required) addTransition(state, [...codes], null, 0);

      const firstCode = codes[firstPosition];
      const secondCode = codes[secondPosition];
      if (firstCode === PASSED || secondCode === PASSED) continue;

      const extendsFirst = firstCode !== UNVISITED;
      const extendsSecond = secondCode !== UNVISITED;
      const firstEnd = extendsFirst ? getOppositeEnd(firstCode) : firstPosition + FRONTIER_END_OFFSET;
      const secondEnd = extendsSecond ? getOppositeEnd(secondCode) : secondPosition + FRONTIER_END_OFFSET;
      // 同じ断片の両端をつなぐと閉路になる
      if (firstEnd === secondPosition + FRONTIER_END_OFFSET && extendsFirst) continue;

      const firstJunctions = extendsFirst ? getJunctions(firstStationId, getLabel(firstCode), edgeLabel) : [null];
      const secondJunctions = extendsSecond ? getJunctions(secondStationId, getLabel(secondCode), edgeLabel) : [null];
      if (firstJunctions.length === 0 || secondJunctions.length === 0) continue;

      const nextCodes = [...codes];
      if (extendsFirst) nextCodes[firstPosition] = PASSED;
      if (extendsSecond) nextCodes[secondPosition] = PASSED;
      const closes = firstEnd < FRONTIER_END_OFFSET && secondEnd < FRONTIER_END_OFFSET;
      if (closes) {
        if (edgeIndex < firstClosableIndex) continue;
        if (
          nextCodes.some(
            (code, position) =>
              code >= FRAGMENT_END_OFFSET ||
              (code === UNVISITED &&
                frontier[position] != null &&
                requiredStationIds.has(frontier[position] as StationId)),
          )
        ) {
          continue;
        }
      } else {
        for (const [end, oppositeEnd] of [
          [firstEnd, secondEnd],
          [secondEnd, firstEnd],
        ]) {
          if (end < FRONTIER_END_OFFSET) continue;
          const code = codes[end - FRONTIER_END_OFFSET];
          nextCodes[end - FRONTIER_END_OFFSET] = encodeFragmentEnd(
            oppositeEnd,
            code === UNVISITED ? edgeLabel : getLabel(code),
          );
        }
      }

      for (const firstJunction of firstJunctions) {
        for (const secondJunction of secondJunctions) {
          const choice: EdgeChoice = { edge, junctions: [firstJunction, secondJunction] };
          const cost =
            edgeCost +
            (firstJunction == null ? 0 : getTransferCost(firstJunction)) +
            (secondJunction == null ? 0 : getTransferCost(secondJunction));
          if (!closes) {
            addTransition(state, [...nextCodes], choice, cost);
          } else if (
            maximumOutsideTransferCount == null ||
            state.outsideTransferCount + getOutsideTransferCount(cost) <= maximumOutsideTransferCount
          ) {
            partialRoutes.push({ state, remainingCost: cost, totalCost: state.cost + cost, choice, next: null });
          }
        }
      }
    }

    for (const position of leavingPositions) frontier[position] = null;
    states = [...nextStates.values()];
  }

  const routes: EdgeChoice[][] = [];
  let bestCost = 0;
  let worstCost = Number.POSITIVE_INFINITY;
  for (let current = partialRoutes.pop(); current != null; current = partialRoutes.pop()) {
    if (routes.length === 0) bestCost = current.totalCost;
    if (
      getOutsideTransferCount(current.totalCost) === 0 ||
      getOutsideTransferCount(current.totalCost) !== getOutsideTransferCount(bestCost) ||
      (routes.length >= limit && current.totalCost > worstCost)
    ) {
      break;
    }
    // 残りの候補が結果に影響しないと分かれば、期限を過ぎていても順位は確定する
    if (performance.now() >= deadline) return { routes, complete: false };

    const { state, remainingCost } = current;
    if (state.transitions.length === 0) {
      const route: EdgeChoice[] = [];
      for (let part: PartialRoute | null = current; part != null; part = part.next) {
        if (part.choice != null) route.push(part.choice);
      }
      routes.push(route);
      worstCost = current.totalCost;
      continue;
    }
    for (const { previous, choice, cost } of state.transitions) {
      partialRoutes.push({
        state: previous,
        remainingCost: remainingCost + cost,
        totalCost: previous.cost + remainingCost + cost,
        choice,
        next: current,
      });
    }
  }
  return { routes, complete: true };
}
