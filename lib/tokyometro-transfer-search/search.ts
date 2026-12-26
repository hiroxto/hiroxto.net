/**
 * 東京メトロ 改札外乗換検索のアルゴリズム。
 *
 * 異なる発着駅を結ぶ経路のうち、改札外乗換が1回以上あり、同じ駅を再訪しない経路を探す。
 * 乗車区間と乗換を交互に接続し、最初と最後は必ず乗車する。乗換だけの連続移動は扱わない。
 * 発着駅のIDが同じ場合や、発着駅が異駅名乗換の両端に当たる場合は、同一駅として扱い、経路なしを返す。
 * 同駅での乗換は駅の再訪に数えず、異駅名の乗換では両方の駅を訪問済みにする。
 * 同じ路線の再利用は認める。指定する回数上限は改札外乗換だけに適用する。
 * 改札内乗換は既定で候補に含む。includeInsideTransfersがfalseなら、探索時に改札内乗換を除外する。
 * 改札内乗換を除いて経路が存在しなければ、候補は空になる。探索打ち切り時は手順5に従う。
 * outsideTransferIdsで改札外乗換を許可する地点を指定する。省略時は全地点で許可し、空配列や不正なIDはエラーにする。
 * 同駅の乗換は駅IDで指定する。異駅名の乗換は接続定義の始点駅のIDで指定し、両方向に適用する。
 * 経路には、許可した地点の一部だけを使ってもよい。許可していない地点でも、駅の通過や、
 * includeInsideTransfersがtrueの場合の改札内乗換は認める。
 * requiredOutsideTransferIdsで、経路内で必ず改札外乗換する地点を指定する。既定は空配列。
 * 駅の通過や改札内乗換は、指定した地点での改札外乗換に数えない。
 * 必須地点に許可していない地点が含まれる場合や、必須地点の数が指定した回数上限を超える場合はエラーにする。
 * 異駅名の乗換を必須にした場合は、どちらの方向でも条件を満たす。
 * 距離はすべて0.1km単位の整数で扱い、徒歩乗換の距離は加算しない。
 *
 * 1. 発着駅と検索条件に合わせて縮約した路線網を作る（route-graph.ts）。
 *    必須地点が発着駅に当たる場合や、縮約した路線網に残らない場合は、経路なしの確定結果を返す。
 * 2. フロンティア法で、改札外乗換回数が最多の経路を評価の良い順に列挙する（frontier-search.ts）。
 *    発見的な枝刈りは使わないため、列挙を終えれば最大回数と順位は確定する。
 *    maximumOutsideTransferCountが利用できる地点数より少ない場合だけ、使用済みの回数も探索の状態に含める。
 * 3. 比較順は改札外乗換の多い順、改札内乗換の少ない順、実乗車距離の短い順、経路キー順とし、上位20件を返す。
 *    経路キーは探索中に比較できないため、20件目と回数・距離が同じ経路もすべて列挙してから並べ替える。
 *    最大回数の候補だけを返し、20件未満でも少ない回数の経路で補充しない。
 * 4. 実行時間の目安の既定値は5秒とし、画面からdurationLimitMsをミリ秒単位の正の整数で指定できる。
 *    期限は、辺を1本処理するたびと、経路を1段復元するたびに確認する。
 * 5. 期限に達した場合はtruncatedをtrueにする。経路は路線網の全体を処理した後に復元するため、
 *    それより前に期限に達すると候補は空になる。候補が空でもtruncatedがtrueなら、経路が存在しないとは確定していない。
 *    outsideTransferUpperBoundは、未探索の経路も含めた改札外乗換回数の上限を表す。
 *    候補の改札外乗換回数がこの上限に達していれば、最大回数は確定する。候補の順位は未確定の場合がある。
 *
 * 運賃は経路探索と分けて求める。ダイクストラ法で発駅から各駅への最短運賃計算距離を計算し、
 * 距離帯別運賃と特定区間の運賃を適用する。発駅から着駅までの運賃と、発駅から各改札外出場駅までの運賃を比較し、
 * IC・きっぷそれぞれの最大値を経路の運賃とする。探索時の実乗車距離と運賃計算距離は区別する。
 * outsideTransferIdsとincludeInsideTransfersは、運賃計算用の最短距離に適用しない。
 */

import type { z } from 'zod';
import {
  type CrossStationTransfer,
  type LineId,
  SAME_STATION_OUTSIDE_TRANSFERS,
  type StationId,
  type TransferType,
} from '@/lib/tokyometro-core/data';
import { getShortestFareDistances } from '@/lib/tokyometro-core/distances';
import { calculateRouteFare } from '@/lib/tokyometro-core/fare';
import { getSameStationTransferTypes } from '@/lib/tokyometro-core/network';
import { isSameStation } from '@/lib/tokyometro-core/stations';
import type { RouteLeg, RouteResult, TransferStep, TraversalStep } from '@/lib/tokyometro-core/types';
import { type EdgeChoice, searchFrontier } from '@/lib/tokyometro-transfer-search/frontier-search';
import { allOutsideTransferIds } from '@/lib/tokyometro-transfer-search/outside-transfers';
import {
  createRouteEdges,
  getOppositeStation,
  type RouteEdge,
  reverseRides,
} from '@/lib/tokyometro-transfer-search/route-graph';
import {
  MAX_OUTSIDE_TRANSFER_COUNT,
  maximumOutsideTransferCountSchema,
  outsideTransferConditionsSchema,
  routeSearchOptionsSchema,
} from '@/lib/tokyometro-transfer-search/validation';

export { MAX_OUTSIDE_TRANSFER_COUNT } from '@/lib/tokyometro-transfer-search/validation';

/** 検索候補と、探索の完了状況および最大回数の上限。 */
export type RouteSearchResult = {
  /** 発見済みの最大改札外乗換回数を持つ候補。順位順で最大20件。 */
  routes: RouteResult[];
  /** 未探索部分により最大回数または上位候補の順位が未確定ならtrue。 */
  truncated: boolean;
  /** 未探索部分を含む改札外乗換回数の上限。候補の回数と一致すれば最大回数は確定。 */
  outsideTransferUpperBound: number;
};

/** 同駅で改札外乗換できる駅。同じ駅の複数の路線ペアは1つの地点にまとめる。 */
const sameStationOutsideTransferIds = new Set<StationId>(
  SAME_STATION_OUTSIDE_TRANSFERS.map(([stationId]) => stationId),
);

/** 列挙された辺の一覧を、発駅から着駅までの移動記録に並べ替える。 */
function buildSteps(
  originStationId: StationId,
  destinationStationId: StationId,
  choices: readonly EdgeChoice[],
): TraversalStep[] {
  const edgesByStation = new Map<StationId, RouteEdge[]>();
  const transferTypes = new Map<StationId, TransferType>();
  for (const { edge, junctions } of choices) {
    for (const [side, stationId] of edge.stationIds.entries()) {
      edgesByStation.set(stationId, [...(edgesByStation.get(stationId) ?? []), edge]);
      const junction = junctions[side];
      if (junction != null) transferTypes.set(stationId, junction);
    }
  }

  /** 経路で使う2本の辺のうち、直前の辺ではない方を返す。 */
  function getNextEdge(stationId: StationId, previousEdge: RouteEdge | null): RouteEdge {
    const edge = edgesByStation.get(stationId)?.find((candidate) => candidate !== previousEdge);
    if (edge == null) throw new Error(`経路の続きが見つかりません: ${stationId}`);
    return edge;
  }

  const steps: TraversalStep[] = [];
  let currentStationId = originStationId;
  let previousEdge: RouteEdge | null = null;
  // 直前に乗車した路線。徒歩乗換の前後の路線を求めるために使う。
  let previousLineId: LineId | null = null;

  while (currentStationId !== destinationStationId) {
    const edge = getNextEdge(currentStationId, previousEdge);
    const nextStationId = getOppositeStation(edge, currentStationId);

    if (edge.kind === 'ride') {
      const transferType = transferTypes.get(currentStationId);
      if (transferType != null && previousLineId != null) {
        steps.push({
          kind: 'transfer',
          fromStationId: currentStationId,
          toStationId: currentStationId,
          fromLineId: previousLineId,
          toLineId: edge.lineId,
          type: transferType,
        });
      }
      steps.push(...(edge.stationIds[0] === currentStationId ? edge.rides : reverseRides(edge.rides)));
      previousLineId = edge.lineId;
    } else {
      const nextEdge = getNextEdge(nextStationId, edge);
      if (previousLineId == null || nextEdge.kind !== 'ride') {
        throw new Error(`徒歩乗換の前後が乗車ではありません: ${currentStationId}:${nextStationId}`);
      }
      steps.push({
        kind: 'transfer',
        fromStationId: currentStationId,
        toStationId: nextStationId,
        fromLineId: previousLineId,
        toLineId: nextEdge.lineId,
        type: edge.connection.type,
      });
    }

    previousEdge = edge;
    currentStationId = nextStationId;
  }

  return steps;
}

/** 乗車記録を乗換の位置で区切り、連続する乗車の距離を合算して表示用の区間を作る。 */
function buildLegs(originStationId: StationId, steps: TraversalStep[]): RouteLeg[] {
  // 乗換ごとに確定した表示用乗車区間。
  const legs: RouteLeg[] = [];
  // 連続する乗車を集約中の区間。乗換直後はnull。
  let currentLeg: RouteLeg | null = null;
  // 移動記録の処理時点での現在駅。
  let currentStationId = originStationId;

  for (const step of steps) {
    if (step.kind === 'transfer') {
      if (currentLeg != null) {
        legs.push(currentLeg);
        currentLeg = null;
      }

      currentStationId = step.toStationId;
      continue;
    }

    if (currentLeg == null) {
      currentLeg = {
        fromStationId: currentStationId,
        toStationId: step.toStationId,
        lineId: step.lineId,
        distanceTenths: step.distanceTenths,
      };
    } else {
      currentLeg.toStationId = step.toStationId;
      currentLeg.distanceTenths += step.distanceTenths;
    }

    currentStationId = step.toStationId;
  }

  if (currentLeg != null) {
    legs.push(currentLeg);
  }

  return legs;
}

/**
 * 移動記録を表示用の経路へ変換する。
 * 発駅から着駅までの運賃と、発駅から各改札外出場駅までの運賃を比較し、最大値を採用する。
 * 異駅名の乗換では出場側の駅を使い、IC・きっぷそれぞれの最大値を求める。
 */
function buildRouteResult(
  originStationId: StationId,
  destinationStationId: StationId,
  steps: TraversalStep[],
  shortestDistances: Map<StationId, number>,
): RouteResult {
  // 移動記録から抽出した、経路順の乗換一覧。
  const transfers = steps
    .filter((step): step is TransferStep => step.kind === 'transfer')
    .map(({ kind: _kind, ...transfer }) => transfer);
  // 経路順に並んだ改札外乗換。運賃確認と回数集計に使う。
  const outsideTransfers = transfers.filter((transfer) => transfer.type === 'outside');

  const legs = buildLegs(originStationId, steps);

  return {
    key: steps
      .map((step) =>
        step.kind === 'ride'
          ? `${step.lineId}:${step.fromStationId}>${step.toStationId}`
          : `${step.type}:${step.fromLineId}>${step.toLineId}:${step.fromStationId}>${step.toStationId}`,
      )
      .join('|'),
    legs,
    transfers,
    outsideTransferCount: outsideTransfers.length,
    insideTransferCount: transfers.length - outsideTransfers.length,
    actualDistanceTenths: legs.reduce((total, leg) => total + leg.distanceTenths, 0),
    ...calculateRouteFare(originStationId, destinationStationId, transfers, shortestDistances),
  };
}

/** 改札外乗換数の降順、改札内乗換数・実乗車距離の昇順、経路キーの順で比較する。 */
function compareRoutes(first: RouteResult, second: RouteResult): number {
  return (
    second.outsideTransferCount - first.outsideTransferCount ||
    first.insideTransferCount - second.insideTransferCount ||
    first.actualDistanceTenths - second.actualDistanceTenths ||
    first.key.localeCompare(second.key)
  );
}

/** 返却候補数の上限。 */
export const SEARCH_RESULT_LIMIT = 20;
/** 前処理を含む検索時間の目安となる既定値。単位はミリ秒。 */
export const SEARCH_DURATION_LIMIT_MS = 5_000;

/** 改札外・改札内乗換の利用条件と検索時間の目安。省略した項目は既定値を使う。項目と検証はrouteSearchOptionsSchemaで定義する。 */
export type RouteSearchOptions = z.input<typeof routeSearchOptionsSchema>;

/** 指定回数が1以上かつ公開上限以下の整数かを判定する。 */
export function isValidMaximumOutsideTransferCount(value: number): boolean {
  return maximumOutsideTransferCountSchema.safeParse(value).success;
}

/**
 * 指定した発着駅と回数上限で探索し、見つかった経路のうち改札外乗換回数が最多のものを最大20件返す。
 * maximumOutsideTransferCountがnullなら、利用可能な改札外乗換地点数を上限にする。
 * optionsで改札外乗換地点の利用許可と必須指定、改札内乗換の利用可否、検索時間の目安を指定する。
 * 回数上限・検索時間・改札外乗換IDが不正、利用許可が空、必須指定が利用許可や最大回数と矛盾する場合はエラーにする。
 * 上記の入力検証後、発着駅が同じ場合は探索せず、経路なしの確定結果を返す。
 * 探索打ち切り時の候補・最大回数・順位の確定状況はRouteSearchResultを参照する。
 */
export function searchRoutes(
  originStationId: StationId,
  destinationStationId: StationId,
  maximumOutsideTransferCount: number | null = null,
  options: RouteSearchOptions = {},
): RouteSearchResult {
  if (maximumOutsideTransferCount != null && !isValidMaximumOutsideTransferCount(maximumOutsideTransferCount)) {
    throw new Error(`最大改札外乗換回数は1〜${MAX_OUTSIDE_TRANSFER_COUNT}回で指定してください`);
  }

  const outsideTransferValidation = outsideTransferConditionsSchema.safeParse({
    outsideTransferIds: options.outsideTransferIds ?? allOutsideTransferIds,
    requiredOutsideTransferIds: options.requiredOutsideTransferIds,
    maximumOutsideTransferCount,
  });
  if (!outsideTransferValidation.success) {
    throw new Error(outsideTransferValidation.error.issues[0].message);
  }
  const optionsValidation = routeSearchOptionsSchema.safeParse(options);
  if (!optionsValidation.success) {
    throw new Error(optionsValidation.error.issues[0].message);
  }
  const allowedIds = new Set<StationId>(outsideTransferValidation.data.outsideTransferIds);
  const requiredIds = new Set<StationId>(outsideTransferValidation.data.requiredOutsideTransferIds);
  const includeInsideTransfers = optionsValidation.data.includeInsideTransfers ?? true;
  // 検索全体の終了期限。performance.nowと同じ時刻基準。
  const searchDeadline = performance.now() + (optionsValidation.data.durationLimitMs ?? SEARCH_DURATION_LIMIT_MS);

  const noRoutes: RouteSearchResult = { routes: [], truncated: false, outsideTransferUpperBound: 0 };
  if (isSameStation(originStationId, destinationStationId)) return noRoutes;

  const edges = createRouteEdges(originStationId, destinationStationId, (connection: CrossStationTransfer) =>
    connection.type === 'outside' ? allowedIds.has(connection.fromStationId) : includeInsideTransfers,
  );

  // 縮約した路線網に残り、発着駅に当たらない改札外乗換地点だけを利用できる。
  const availableStationIds = new Set(
    edges
      .flatMap((edge) => edge.stationIds)
      .filter(
        (stationId) =>
          stationId !== originStationId &&
          stationId !== destinationStationId &&
          sameStationOutsideTransferIds.has(stationId) &&
          allowedIds.has(stationId),
      ),
  );
  const availableConnectionIds = new Set(
    edges.flatMap((edge) =>
      edge.kind === 'walk' && edge.connection.type === 'outside' ? [edge.connection.fromStationId] : [],
    ),
  );
  if ([...requiredIds].some((id) => !availableStationIds.has(id) && !availableConnectionIds.has(id))) return noRoutes;

  const availableOutsideCount = availableStationIds.size + availableConnectionIds.size;
  const maximumOutsideCount = Math.min(availableOutsideCount, maximumOutsideTransferCount ?? availableOutsideCount);
  const { routes: choices, complete } = searchFrontier(edges, {
    originStationId,
    destinationStationId,
    getSameStationTransferTypes: (stationId, fromLineId, toLineId) =>
      getSameStationTransferTypes(stationId, fromLineId, toLineId).filter((type) =>
        type === 'outside' ? allowedIds.has(stationId) : includeInsideTransfers,
      ),
    requiredStationIds: new Set([...requiredIds].filter((id) => availableStationIds.has(id))),
    isRequiredEdge: (edge) =>
      edge.kind === 'walk' && edge.connection.type === 'outside' && requiredIds.has(edge.connection.fromStationId),
    maximumOutsideTransferCount: maximumOutsideCount < availableOutsideCount ? maximumOutsideCount : null,
    limit: SEARCH_RESULT_LIMIT,
    deadline: searchDeadline,
  });

  // 発駅から全駅への最短運賃計算距離。候補間で共用する。
  const shortestDistances = getShortestFareDistances(originStationId);
  const routes = choices
    .map((choice) =>
      buildRouteResult(
        originStationId,
        destinationStationId,
        buildSteps(originStationId, destinationStationId, choice),
        shortestDistances,
      ),
    )
    .sort(compareRoutes)
    .slice(0, SEARCH_RESULT_LIMIT);

  return {
    routes,
    truncated: !complete,
    outsideTransferUpperBound: routes[0]?.outsideTransferCount ?? (complete ? 0 : maximumOutsideCount),
  };
}
