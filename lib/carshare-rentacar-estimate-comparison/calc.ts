import type {
    CarShareDistanceChargeMode,
    CarshareRentacarEstimateComparisonInput,
    CarshareRentacarEstimateComparisonResult,
    CheaperService,
} from './types';

const timesCarDistanceChargePerKm = 20;
const distanceChargeFreeKm = 20;

function calcCarShareDistanceCharge(
    distanceKm: number,
    carShareDistanceChargeMode: CarShareDistanceChargeMode,
): number {
    const chargeableDistanceKm =
        carShareDistanceChargeMode === 'after20km' ? Math.max(distanceKm - distanceChargeFreeKm, 0) : distanceKm;

    return Math.round(chargeableDistanceKm * timesCarDistanceChargePerKm);
}

function calcRentalCarGasolineCost(
    distanceKm: number,
    gasolinePricePerLiter: number,
    fuelEfficiencyKmPerLiter: number,
): number {
    return Math.round((distanceKm / fuelEfficiencyKmPerLiter) * gasolinePricePerLiter);
}

export function compareCarshareRentacarEstimate(
    input: CarshareRentacarEstimateComparisonInput,
): CarshareRentacarEstimateComparisonResult {
    const carShareDistanceCharge = calcCarShareDistanceCharge(input.distanceKm, input.carShareDistanceChargeMode);
    const rentalCarGasolineCost = calcRentalCarGasolineCost(
        input.distanceKm,
        input.gasolinePricePerLiter,
        input.fuelEfficiencyKmPerLiter,
    );
    const carShareTotal = Math.round(input.carShareUsageFee + carShareDistanceCharge);
    const rentalCarTotal = Math.round(input.rentalCarUsageFee + rentalCarGasolineCost);
    const difference = Math.abs(carShareTotal - rentalCarTotal);
    let cheaperService: CheaperService = 'same';

    if (carShareTotal < rentalCarTotal) {
        cheaperService = 'carShare';
    } else if (rentalCarTotal < carShareTotal) {
        cheaperService = 'rentalCar';
    }

    return {
        carShareTotal,
        rentalCarTotal,
        difference,
        cheaperService,
    };
}
