/**
 * 最短距離計算の共通仕様。
 * 距離は0.1km単位の整数とし、実乗車距離と運賃計算距離を別々に計算・保存する。
 * 異駅名の徒歩乗換は距離0とし、同一駅として扱う駅間の距離は0のまま返す。
 * 乗換地点の選択条件、路線の接続制約、駅の再訪制限は適用しない。到達できない駅の距離はInfinityとする。
 * 起点ごとの結果はモジュール内で共有する。呼出側は返されたMapを変更しない。
 */
import { FARE_CALCULATION_DISTANCE_OVERRIDES, type StationId } from '@/lib/tokyometro-core/data';
import { createMinHeap } from '@/lib/tokyometro-core/min-heap';
import { graph, type RideEdge, stationIds } from '@/lib/tokyometro-core/network';

/** 駅IDを辞書順に並べ、往復で共通の駅間キーを作る。 */
function getStationPairKey(firstStationId: StationId, secondStationId: StationId): string {
    return firstStationId < secondStationId
        ? `${firstStationId}:${secondStationId}`
        : `${secondStationId}:${firstStationId}`;
}

/** 「辞書順の駅ID1:駅ID2」をキー、運賃計算距離（0.1km単位）を値とする補正表。往復で同じ値を使う。 */
const fareCalculationDistanceOverrides = new Map(
    FARE_CALCULATION_DISTANCE_OVERRIDES.map(([firstStationId, secondStationId, distanceTenths]) => [
        getStationPairKey(firstStationId, secondStationId),
        distanceTenths,
    ]),
);

/** 起点ごとの最短実距離を保存する。主探索の距離下限に使う。 */
const actualShortestDistanceCache = new Map<StationId, Map<StationId, number>>();
/** 起点ごとの最短運賃計算距離を保存する。運賃表示に使う。 */
const fareShortestDistanceCache = new Map<StationId, Map<StationId, number>>();

/**
 * ダイクストラ法で起点から全駅への最短距離を求める。最小ヒープを使い、計算量はO(V + E log(E + 1))。
 * Vは駅数、Eは接続数。距離を更新するたびに駅と更新後の距離をヒープに追加する。
 * 取り出した候補の距離が更新済みなら、その候補は捨てる。
 * 乗車距離はgetRideDistanceで指定し、異駅名の徒歩乗換は距離0として扱う。
 * 路線の接続制約や駅の再訪制限は適用しない。到達不能な駅の距離はInfinityのまま返す。
 */
function calculateShortestDistances(
    originStationId: StationId,
    getRideDistance: (fromStationId: StationId, edge: RideEdge) => number,
): Map<StationId, number> {
    // 起点から各駅までの最短距離。単位は0.1km。
    const distances = new Map<StationId, number>(stationIds.map((stationId) => [stationId, Number.POSITIVE_INFINITY]));
    const queue = createMinHeap<{ stationId: StationId; distance: number }>(
        (first, second) => first.distance - second.distance,
    );
    distances.set(originStationId, 0);
    queue.push({ stationId: originStationId, distance: 0 });

    for (let current = queue.pop(); current != null; current = queue.pop()) {
        const { stationId: currentStationId, distance: currentDistance } = current;
        // より短い距離で登録し直した駅の古い候補は展開しない。
        if (currentDistance !== distances.get(currentStationId)) continue;

        for (const edge of graph.get(currentStationId) ?? []) {
            // 現在駅を経由して隣接駅へ進む場合の距離。
            const nextDistance = currentDistance + (edge.kind === 'ride' ? getRideDistance(currentStationId, edge) : 0);

            if (nextDistance < (distances.get(edge.stationId) ?? Number.POSITIVE_INFINITY)) {
                distances.set(edge.stationId, nextDistance);
                queue.push({ stationId: edge.stationId, distance: nextDistance });
            }
        }
    }

    return distances;
}

/** 実乗車距離で求めた最短距離を返し、起点ごとに再利用する。徒歩距離は0。 */
export function getShortestActualDistances(originStationId: StationId): Map<StationId, number> {
    // 同じ条件で計算済みの値。存在すれば再計算を省く。
    const cached = actualShortestDistanceCache.get(originStationId);
    if (cached != null) return cached;

    // 起点から各駅までの最短距離。単位は0.1km。
    const distances = calculateShortestDistances(originStationId, (_fromStationId, edge) => edge.distanceTenths);
    actualShortestDistanceCache.set(originStationId, distances);
    return distances;
}

/**
 * 運賃計算用の駅間補正を適用して最短距離を求め、起点ごとに再利用する。
 */
export function getShortestFareDistances(originStationId: StationId): Map<StationId, number> {
    // 同じ条件で計算済みの値。存在すれば再計算を省く。
    const cached = fareShortestDistanceCache.get(originStationId);
    if (cached != null) return cached;

    /** 駅間に運賃計算距離の補正があれば適用し、それ以外は実乗車距離を使う。 */
    function getRideDistance(fromStationId: StationId, edge: RideEdge): number {
        return (
            fareCalculationDistanceOverrides.get(getStationPairKey(fromStationId, edge.stationId)) ??
            edge.distanceTenths
        );
    }
    // 起点から各駅までの最短距離。単位は0.1km。
    const distances = calculateShortestDistances(originStationId, getRideDistance);

    fareShortestDistanceCache.set(originStationId, distances);
    return distances;
}
