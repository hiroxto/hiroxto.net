import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchRoutes } from './search';

describe('searchRoutes', () => {
  beforeEach(() => {
    // 経路の検証は実行環境の速度に依存させず、打ち切りは探索時間で個別に再現する。
    vi.spyOn(performance, 'now').mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('東京から浅草の上限1回検索で改札内乗換を無効にすると経路なしと確定する', () => {
    expect(searchRoutes('tokyo', 'asakusa', 1, { includeInsideTransfers: false })).toEqual({
      routes: [],
      truncated: false,
      outsideTransferUpperBound: 0,
    });
  });

  it('東京から浅草の上限1回検索には大手町で改札内乗換する6.4kmの候補を含む', () => {
    // 公式営業キロ: 東京―大手町0.6 + 大手町―三越前0.7 + 三越前―浅草5.1。
    const result = searchRoutes('tokyo', 'asakusa', 1);
    expect(result.truncated).toBe(false);
    expect(result.outsideTransferUpperBound).toBe(1);
    expect(result.routes[0]).toMatchObject({
      outsideTransferCount: 1,
      insideTransferCount: 1,
      actualDistanceTenths: 64,
      legs: [
        { fromStationId: 'tokyo', toStationId: 'otemachi', lineId: 'marunouchi' },
        { fromStationId: 'otemachi', toStationId: 'mitsukoshimae', lineId: 'hanzomon' },
        { fromStationId: 'mitsukoshimae', toStationId: 'asakusa', lineId: 'ginza' },
      ],
      transfers: [{ type: 'inside' }, { type: 'outside' }],
    });
  });

  it.each([
    ['honancho', 'kita-ayase'],
    ['kita-ayase', 'honancho'],
  ] as const)('%sから%sは改札外乗換14回の既知の経路を発見する', (from, to) => {
    // レビューで確認した駅を再訪しない14回の経路は、両方向で利用できる。
    const result = searchRoutes(from, to);
    expect(result.routes.length).toBeGreaterThan(0);
    expect(result.routes[0].outsideTransferCount).toBe(14);
  });

  it('桜田門から浅草は路線を再利用する改札外乗換14回の候補を返す', () => {
    // 改札外乗換14か所をすべて通る片道経路がある。
    const { routes } = searchRoutes('sakuradamon', 'asakusa');
    const firstRouteLineIds = routes[0].legs.map((leg) => leg.lineId);

    expect(routes.length).toBeGreaterThan(0);
    expect(routes.length).toBeLessThanOrEqual(20);
    expect(routes.every((route) => route.outsideTransferCount === 14)).toBe(true);
    expect(new Set(firstRouteLineIds).size).toBeLessThan(firstRouteLineIds.length);
  });

  it('最大改札外乗換回数を3回にすると改札外乗換3回の上位20経路を返す', () => {
    const { routes } = searchRoutes('sakuradamon', 'asakusa', 3);

    expect(routes).toHaveLength(20);
    expect(routes.every((route) => route.outsideTransferCount === 3)).toBe(true);
  });

  it('桜田門から浅草の上限3回は上位20件を改札内乗換数・距離・経路キーの順に返す', () => {
    const { routes } = searchRoutes('sakuradamon', 'asakusa', 3);
    // 深さ優先で全経路を列挙する別の実装で確定させた値。
    expect(routes.map((route) => [route.insideTransferCount, route.actualDistanceTenths])).toEqual([
      [0, 82],
      [0, 86],
      [0, 90],
      [0, 110],
      [0, 112],
      [0, 113],
      [0, 123],
      [0, 226],
      [1, 85],
      [1, 89],
      [1, 91],
      [1, 95],
      [1, 96],
      [1, 96],
      [1, 98],
      [1, 98],
      [1, 103],
      [1, 103],
      [1, 104],
      [1, 104],
    ]);
    // 同じ乗換数・距離の2件は、経路キーで上野乗換が仲御徒町乗換より先になる。
    expect(
      routes
        .filter((route) => route.insideTransferCount === 1 && route.actualDistanceTenths === 104)
        .map((route) => route.transfers.at(-1)?.fromStationId),
    ).toEqual(['ueno', 'naka-okachimachi']);
  });

  it.each([
    ['sakuradamon', 'asakusa', 4],
    ['sakuradamon', 'asakusa', 10],
    ['wakoshi', 'nishi-funabashi', 10],
    ['honancho', 'kita-ayase', 10],
  ] as const)('%sから%sの上限%s回は上限と同じ回数の20経路を確定する', (from, to, maximum) => {
    const result = searchRoutes(from, to, maximum);
    expect(result.truncated).toBe(false);
    expect(result.outsideTransferUpperBound).toBe(maximum);
    expect(result.routes.map((route) => route.outsideTransferCount)).toEqual(Array(20).fill(maximum));
  });

  it('最大改札外乗換回数を1回にしても改札内乗換は1回に制限しない', () => {
    const { routes } = searchRoutes('sakuradamon', 'asakusa', 1);

    expect(routes.every((route) => route.outsideTransferCount === 1)).toBe(true);
    expect(routes.some((route) => route.insideTransferCount > 1)).toBe(true);
  });

  it('経路の運賃と表示距離にも第13条の運賃計算キロ程を適用する', () => {
    const { routes } = searchRoutes('shibuya', 'shimbashi', 1);
    const route = routes.find((candidate) =>
      candidate.transfers.some(
        (transfer) => transfer.fromStationId === 'toranomon' && transfer.toStationId === 'toranomon-hills',
      ),
    );

    expect(route).toBeDefined();
    expect(route?.shortestDistanceTenths).toBe(60);
    expect(route?.fare).toEqual({ ic: 178, ticket: 180 });
  });

  it('表参道から外苑前は途中の改札外出場駅までの運賃を下回らない', () => {
    // 発着間0.7kmは178円だが、池袋8.8km・上野9.6kmまでの収受額は209円。
    const result = searchRoutes('omote-sando', 'gaiemmae');
    expect(result.routes.length).toBeGreaterThan(0);
    for (const route of result.routes) {
      expect(route.outsideTransferCount).toBe(14);
      expect(route.shortestDistanceTenths).toBe(7);
      expect(route.fare).toEqual({ ic: 209, ticket: 210 });
      expect(route.fareCheckpoints).toContainEqual({
        stationId: 'ikebukuro',
        shortestDistanceTenths: 88,
        fare: { ic: 209, ticket: 210 },
      });
    }
  }, 10_000);

  it.each([
    { from: 'sakuradamon', to: 'nijubashimae', exit: 'yurakucho', distance: 10 },
    { from: 'nijubashimae', to: 'sakuradamon', exit: 'hibiya', distance: 7 },
  ] as const)('$fromから$toの異駅名乗換は出場する側の$exitを運賃計算に使う', ({ from, to, exit, distance }) => {
    const result = searchRoutes(from, to, 1);
    expect(result.routes[0]).toMatchObject({
      outsideTransferCount: 1,
      insideTransferCount: 0,
      actualDistanceTenths: 17,
      fareCheckpoints: [{ stationId: exit, shortestDistanceTenths: distance, fare: { ic: 178, ticket: 180 } }],
    });
  });

  it('乗車駅と降車駅が同じ場合は経路を返さない', () => {
    // 片道経路は異なる発着駅を前提とするため、同駅指定の期待件数は0件。
    expect(searchRoutes('ginza', 'ginza')).toEqual({ routes: [], truncated: false, outsideTransferUpperBound: 0 });
  });

  it('出発駅を再訪しないと到達できない場合は経路を返さない', () => {
    // 北綾瀬へは綾瀬を経由する必要があるため、綾瀬発の片道経路では改札外乗換を挟めない。
    expect(searchRoutes('ayase', 'kita-ayase')).toEqual({
      routes: [],
      truncated: false,
      outsideTransferUpperBound: 0,
    });
  });

  it('霞ケ関から虎ノ門ヒルズは改札外乗換を含む経路がないと確定する', () => {
    // 虎ノ門ヒルズへ乗車で入れる隣接駅は霞ケ関と神谷町だけで、神谷町側の日比谷線は中目黒で行き止まりになる。
    // 発駅の霞ケ関を再訪せずに改札外乗換を挟む経路はない。
    expect(searchRoutes('kasumigaseki', 'toranomon-hills')).toEqual({
      routes: [],
      truncated: false,
      outsideTransferUpperBound: 0,
    });
  });

  it('探索時間が0の場合は未探索の候補を完全な結果としない', () => {
    expect(searchRoutes('tokyo', 'asakusa', 1, { durationLimitMs: 0 })).toEqual({
      routes: [],
      truncated: true,
      outsideTransferUpperBound: 1,
    });
  });
});

describe('searchRoutesの入力検証', () => {
  it.each([0, 15, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    '最大改札外乗換回数 %s は同駅発着でもエラーにする',
    (value) => {
      expect(() => searchRoutes('tokyo', 'tokyo', value)).toThrow('最大改札外乗換回数は1〜14回で指定してください');
    },
  );
  it('利用可能な改札外乗換駅が空の場合はエラーにする', () => {
    expect(() => searchRoutes('tokyo', 'tokyo', null, { outsideTransferIds: [] })).toThrow(
      '利用する改札外乗換駅を1つ以上選択してください',
    );
  });
  it('東京駅は改札外乗換駅として指定できない', () => {
    expect(() => searchRoutes('tokyo', 'tokyo', null, { outsideTransferIds: ['tokyo'] })).toThrow(
      '指定された改札外乗換駅が見つかりません',
    );
  });
  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('探索時間 %s は同駅発着でもエラーにする', (value) => {
    expect(() => searchRoutes('tokyo', 'tokyo', null, { durationLimitMs: value })).toThrow(
      '探索時間は0以上の有限値で指定してください',
    );
  });
  it('正しい改札外乗換駅と0の探索時間では同駅発着の確定結果を返す', () => {
    expect(searchRoutes('tokyo', 'tokyo', 14, { outsideTransferIds: ['ueno'], durationLimitMs: 0 })).toEqual({
      routes: [],
      truncated: false,
      outsideTransferUpperBound: 0,
    });
  });
});

describe('異駅名の同一駅を発着に指定した場合', () => {
  it.each([
    ['ueno-hirokoji', 'naka-okachimachi'],
    ['naka-okachimachi', 'ueno-hirokoji'],
    ['akasaka-mitsuke', 'nagatacho'],
    ['nagatacho', 'akasaka-mitsuke'],
  ] as const)('%sから%sは同駅発着として拒否する', (from, to) => {
    expect(searchRoutes(from, to, 1)).toEqual({ routes: [], truncated: false, outsideTransferUpperBound: 0 });
  });
});
