import { describe, expect, it } from 'vitest';
import { estimateService, type TimesCarStage } from './service-estimate';

function timesCarDistanceCharge(timesCarStage: TimesCarStage, distanceKm: number, allDistance = false) {
  return estimateService({
    service: 'timesCar',
    distanceKm,
    gasolinePrice: '',
    fuelEfficiency: '',
    usageFee: 5000,
    allDistance,
    timesCarStage,
    toyotaPlan: '12',
    toyotaHours: '',
  })?.runningCost;
}

describe('タイムズカーのステージ別の距離料金', () => {
  it.each<[TimesCarStage, number, number]>([
    ['1-2', 20, 0],
    ['1-2', 21, 20],
    ['3', 20, 0],
    ['3', 34, 0],
    ['3', 35, 0],
    ['3', 36, 20],
    ['4', 69, 0],
    ['4', 70, 0],
    ['4', 71, 20],
  ])('20km超過分に課金する場合、ステージ%sで%skm走ると距離料金は%s円になる', (stage, distanceKm, expected) => {
    expect(timesCarDistanceCharge(stage, distanceKm)).toBe(expected);
  });
  it.each<TimesCarStage>(['1-2', '3', '4'])('全走行距離に課金する場合、ステージ%sでも割り引かない', (stage) => {
    expect(timesCarDistanceCharge(stage, 100, true)).toBe(2000);
  });
});
