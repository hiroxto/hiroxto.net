import { describe, expect, it, vi } from 'vitest';

// 駅IDだけを借りた検証用グラフ。距離・路線は実際の路線網を表さない。
// M: A--2--S0 / Z: S0--1--S1--1--…--1--S8--1--D / G: S0--1--S1--1--…--1--S8
// S0からS8まではZとGが並行し、どの区間も同じ距離とする。S0のMとZの間だけ改札外乗換で、ほかは改札内乗換。
// A=東京、S0=大手町、D=浅草。S1〜S8はstopsの順に並べる。
vi.mock('@/lib/tokyometro-core/data', () => {
  const stops = ['ueno', 'ginza', 'shibuya', 'shinjuku', 'ikebukuro', 'iidabashi', 'kudanshita', 'nihombashi'];
  const parallelStations = [['otemachi', 0], ...stops.map((stationId) => [stationId, 1])];
  return {
    STATION_NAMES: Object.fromEntries(['tokyo', 'otemachi', ...stops, 'asakusa'].map((id) => [id, id])),
    LINE_DEFINITIONS: { marunouchi: { name: 'M' }, hanzomon: { name: 'Z' }, ginza: { name: 'G' } },
    LINE_PATHS: [
      {
        lineId: 'marunouchi',
        stations: [
          ['tokyo', 0],
          ['otemachi', 2],
        ],
      },
      { lineId: 'hanzomon', stations: [...parallelStations, ['asakusa', 1]] },
      { lineId: 'ginza', stations: parallelStations },
    ],
    CROSS_STATION_TRANSFERS: [],
    FARE_CALCULATION_DISTANCE_OVERRIDES: [],
    SAME_STATION_OUTSIDE_TRANSFERS: [['otemachi', 'marunouchi', 'hanzomon']],
    SAME_STATION_INSIDE_AND_OUTSIDE_TRANSFERS: [],
  };
});

import { searchRoutes } from './search';

describe('同じ区間を2路線が並行する小規模グラフ', () => {
  it('20位と改札内乗換数・距離が同じ経路が20件を超えて続く場合は、経路キー順で20件を選ぶ', () => {
    // 大手町でZに乗り換えた後、S1〜S7のどこかでGに移り、それより先のS2〜S8でZに戻る経路は28通りあり、すべて同順位になる。
    // 経路キーは「hanzomon」「ginza」が「inside」より先に並ぶため、GへもZへも遠い駅で乗り換える経路が先になる。
    const result = searchRoutes('tokyo', 'asakusa');
    expect(result.truncated).toBe(false);
    expect(result.outsideTransferUpperBound).toBe(1);
    expect(result.routes.every((route) => route.actualDistanceTenths === 11)).toBe(true);
    expect(
      result.routes.map((route) =>
        route.transfers.filter((transfer) => transfer.type === 'inside').map((transfer) => transfer.fromStationId),
      ),
    ).toEqual([
      [],
      ['kudanshita', 'nihombashi'],
      ['iidabashi', 'nihombashi'],
      ['iidabashi', 'kudanshita'],
      ['ikebukuro', 'nihombashi'],
      ['ikebukuro', 'kudanshita'],
      ['ikebukuro', 'iidabashi'],
      ['shinjuku', 'nihombashi'],
      ['shinjuku', 'kudanshita'],
      ['shinjuku', 'iidabashi'],
      ['shinjuku', 'ikebukuro'],
      ['shibuya', 'nihombashi'],
      ['shibuya', 'kudanshita'],
      ['shibuya', 'iidabashi'],
      ['shibuya', 'ikebukuro'],
      ['shibuya', 'shinjuku'],
      ['ginza', 'nihombashi'],
      ['ginza', 'kudanshita'],
      ['ginza', 'iidabashi'],
      ['ginza', 'ikebukuro'],
    ]);
  });

  it('改札内乗換を無効にすると、並行する路線へ移らない1経路だけを返す', () => {
    const result = searchRoutes('tokyo', 'asakusa', null, { includeInsideTransfers: false });
    expect(result.truncated).toBe(false);
    expect(result.routes.map((route) => route.legs.map((leg) => leg.lineId))).toEqual([['marunouchi', 'hanzomon']]);
  });
});
