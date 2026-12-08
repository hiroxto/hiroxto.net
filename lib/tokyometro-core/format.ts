import { LINE_DEFINITIONS, type LineId } from '@/lib/tokyometro-core/data';

/** 0.1km単位の整数を、小数点以下1桁のkm表記へ変換する。 */
export function formatDistance(distanceTenths: number): string {
    return `${(distanceTenths / 10).toFixed(1)}km`;
}

/** 路線IDに対応する表示名を返す。 */
export function getLineLabel(lineId: LineId): string {
    return LINE_DEFINITIONS[lineId].name;
}
