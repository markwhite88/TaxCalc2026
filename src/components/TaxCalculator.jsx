import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, LabelList, LineChart, Line, Legend } from 'recharts';

// --- 2027 Tax Constants & Brackets (IRS Rev. Proc. 2026-35 & State 2027 Laws) ---
const FEDERAL_BRACKETS_MFJ = [
    { rate: 0.10, min: 0, max: 25600 },
    { rate: 0.12, min: 25601, max: 104050 },
    { rate: 0.22, min: 104051, max: 218250 },
    { rate: 0.24, min: 218251, max: 416650 },
    { rate: 0.32, min: 416651, max: 529100 },
    { rate: 0.35, min: 529101, max: 793650 },
    { rate: 0.37, min: 793651, max: Infinity },
];

const LTCG_BRACKETS_MFJ = [
    { rate: 0.00, max: 102100 },
    { rate: 0.15, max: 633600 },
    { rate: 0.20, max: Infinity },
];

const FEDERAL_STANDARD_DEDUCTION_MFJ = 33200; // 2027 IRS Rev. Proc. 2026-35
const SALT_CAP_BASE = 40800; // 2027 SALT cap ($40,800, phases down above $510,000 MAGI to $10,000 floor)
const SALT_PHASEOUT_START_MFJ = 510000;
const SALT_CAP_FLOOR = 10000;

const SS_WAGE_BASE_2027 = 192300; // 2027 SSA Wage Base (capped per individual earner)
const FEDERAL_MORTGAGE_DEBT_LIMIT = 750000;
const CA_MORTGAGE_DEBT_LIMIT = 1000000;
const CA_SDI_RATE = 0.014; // 2027 CA EDD SDI rate (1.4%, uncapped)
const NIIT_RATE = 0.038;
const NIIT_THRESHOLD_MFJ = 250000;
const HOME_CAPITAL_GAINS_EXCLUSION_MFJ = 500000;

const STATE_STANDARD_DEDUCTIONS_MFJ = {
    'California': 11800, // 2027 CA MFJ standard deduction
    'North Carolina': 25500, // Fixed under NC law
    'Colorado': FEDERAL_STANDARD_DEDUCTION_MFJ, // CO starts with Federal Taxable Income
};

const STATES_WITH_LOCAL_TAX = ['Ohio'];

const STATE_TAX_DATA = {
    // 2027 CA FTB Schedule Y (indexed ~3.4% over 2026) + 1% Mental Health Services Tax above $1,000,000
    'California': [
        { rate: 0.01, min: 0, max: 22912 },
        { rate: 0.02, min: 22913, max: 54314 },
        { rate: 0.04, min: 54315, max: 85722 },
        { rate: 0.06, min: 85723, max: 118996 },
        { rate: 0.08, min: 118997, max: 150394 },
        { rate: 0.093, min: 150395, max: 768218 },
        { rate: 0.103, min: 768219, max: 921854 },
        { rate: 0.113, min: 921855, max: 1000000 },
        { rate: 0.123, min: 1000001, max: 1536426 }, // 11.3% + 1.0% MHST
        { rate: 0.133, min: 1536427, max: Infinity }, // 12.3% + 1.0% MHST
    ],
    // 2027 Colorado Amendment 87 Graduated Income Tax Brackets (effective Jan 1, 2027)
    'Colorado': [
        { rate: 0.037, min: 0, max: 25000 },
        { rate: 0.042, min: 25001, max: 100000 },
        { rate: 0.044, min: 100001, max: 500000 },
        { rate: 0.074, min: 500001, max: 750000 },
        { rate: 0.079, min: 750001, max: 1000000 },
        { rate: 0.084, min: 1000001, max: Infinity },
    ],
    // 2027 Ohio Flat Tax Structure (0% up to $26,050; 2.75% flat above $26,050)
    'Ohio': [
        { rate: 0.00, min: 0, max: 26050 },
        { rate: 0.0275, min: 26051, max: Infinity },
    ],
    // 2027 North Carolina Rate Reduction (down from 3.99% to 3.49%)
    'North Carolina': [
        { rate: 0.0349, min: 0, max: Infinity },
    ],
    'Texas': [],
    'Florida': [],
};

const STATE_ABBREVIATIONS = {
    'California': 'CA', 'Colorado': 'CO', 'Ohio': 'OH',
    'North Carolina': 'NC', 'Texas': 'TX', 'Florida': 'FL'
};

// Sub-Market Presets (note: purchasePrice is the editable anchor; loan = purchasePrice - downPayment)
const SUB_MARKET_PRESETS = {
    'SD Coastal (Bay Park / Oside)': {
        state: 'California',
        values: { purchasePrice: 1350000, downPayment: 270000, mortgageAmount: 1080000, mortgageRate: 5.75, propertyTax: 16875, homeInsurance: 3600, monthlyRent: 4800, maintenanceMonthly: 1125 }
    },
    'SD Current Lease Benchmark': {
        state: 'California',
        values: { purchasePrice: 1350000, downPayment: 270000, mortgageAmount: 1080000, mortgageRate: 5.75, propertyTax: 16875, homeInsurance: 3600, monthlyRent: 3295, maintenanceMonthly: 1125 }
    },
    'Wilmington / Coastal NC': {
        state: 'North Carolina',
        values: { purchasePrice: 575000, downPayment: 115000, mortgageAmount: 460000, mortgageRate: 5.75, propertyTax: 4600, homeInsurance: 2600, monthlyRent: 2600, maintenanceMonthly: 480 }
    },
    'Houston (The Woodlands / Heights)': {
        state: 'Texas',
        values: { purchasePrice: 600000, downPayment: 120000, mortgageAmount: 480000, mortgageRate: 5.75, propertyTax: 13200, homeInsurance: 3400, monthlyRent: 2800, maintenanceMonthly: 500 }
    },
    'Austin, TX': {
        state: 'Texas',
        values: { purchasePrice: 625000, downPayment: 125000, mortgageAmount: 500000, mortgageRate: 5.75, propertyTax: 11250, homeInsurance: 2600, monthlyRent: 2700, maintenanceMonthly: 520 }
    }
};

const DEFAULT_STATE_INPUTS = {
    'California': { purchasePrice: 1350000, downPayment: 270000, mortgageAmount: 1080000, mortgageRate: 5.75, propertyTax: 16875, homeInsurance: 3600, monthlyRent: 3295, maintenanceMonthly: 1125 },
    'Texas': { purchasePrice: 600000, downPayment: 120000, mortgageAmount: 480000, mortgageRate: 5.75, propertyTax: 13200, homeInsurance: 3400, monthlyRent: 2800, maintenanceMonthly: 500 },
    'Colorado': { purchasePrice: 750000, downPayment: 150000, mortgageAmount: 600000, mortgageRate: 5.75, propertyTax: 6000, homeInsurance: 1800, monthlyRent: 2400, maintenanceMonthly: 625 },
    'Ohio': { purchasePrice: 400000, downPayment: 80000, mortgageAmount: 320000, mortgageRate: 5.75, propertyTax: 6000, localTaxRate: 2.5, homeInsurance: 1200, monthlyRent: 1900, maintenanceMonthly: 350 },
    'North Carolina': { purchasePrice: 575000, downPayment: 115000, mortgageAmount: 460000, mortgageRate: 5.75, propertyTax: 4600, homeInsurance: 2600, monthlyRent: 2600, maintenanceMonthly: 480 },
};

const DEFAULT_RETIREMENT_INPUTS = {
    portfolioGrowthRate: 7,
    currentAge: 38,
    retirementAge: 50,
    currentAssets: 1100000, // Baseline invested assets in Rent mode ($1.1M)
    baseAnnualSavings: 25000,
    fiNumber: 2000000,
    swr: 4,
    useExactCashFlowSavings: true,
};

const DEFAULT_BREAKEVEN_INPUTS = {
    annualAppreciationRate: 3,
    annualRentGrowthRate: 3,
    closingCostsBuying: 2,
    closingCostsSelling: 6,
    analysisYears: 30,
    maintenanceRate: 1,
    opportunityReturnRate: 7, // Aligned with FI portfolio real return rate (7%)
    includeNiitOnGain: true
};

// Helper: Resolve purchasePrice, downPayment, and loan amount consistently
function resolveStatePurchaseAndLoan(stateInput = {}) {
    const hasExplicitPrice = stateInput.purchasePrice !== undefined && stateInput.purchasePrice !== '';
    const hasExplicitLoan = stateInput.mortgageAmount !== undefined && stateInput.mortgageAmount !== '';
    const hasExplicitDown = stateInput.downPayment !== undefined && stateInput.downPayment !== '';

    let purchasePrice = hasExplicitPrice ? Math.max(0, Number(stateInput.purchasePrice) || 0) : 0;
    let downPayment = hasExplicitDown ? Math.max(0, Number(stateInput.downPayment) || 0) : 0;
    let mortgageAmount = hasExplicitLoan ? Math.max(0, Number(stateInput.mortgageAmount) || 0) : 0;

    if (!hasExplicitPrice && hasExplicitLoan) {
        downPayment = hasExplicitDown ? downPayment : mortgageAmount * 0.25;
        purchasePrice = mortgageAmount + downPayment;
    } else if (hasExplicitPrice && hasExplicitDown) {
        mortgageAmount = Math.max(0, purchasePrice - downPayment);
    } else if (hasExplicitPrice && !hasExplicitDown && !hasExplicitLoan) {
        downPayment = purchasePrice * 0.20;
        mortgageAmount = Math.max(0, purchasePrice - downPayment);
    }

    const ltv = purchasePrice > 0 ? (mortgageAmount / purchasePrice) * 100 : 0;
    return { purchasePrice, downPayment, mortgageAmount, ltv };
}

// Helper: Calculate effective investable assets for FI in Buy mode (deducting down payment + buyer closing costs)
function getEffectiveFIAssetsForMode({ currentAssets, mode, stateInput, closingCostsBuying = 2 }) {
    const rawAssets = Number(currentAssets) || 0;
    if (mode !== 'buy') {
        return {
            effectiveAssets: rawAssets,
            downPaymentDeducted: 0,
            closingCostsDeducted: 0,
            totalUpfrontCashUsed: 0
        };
    }
    const { purchasePrice, downPayment } = resolveStatePurchaseAndLoan(stateInput);
    const closingCostsDeducted = purchasePrice * ((Number(closingCostsBuying) || 0) / 100);
    const totalUpfrontCashUsed = downPayment + closingCostsDeducted;
    const effectiveAssets = Math.max(0, rawAssets - totalUpfrontCashUsed);
    return {
        effectiveAssets,
        downPaymentDeducted: downPayment,
        closingCostsDeducted,
        totalUpfrontCashUsed
    };
}

// Helper: Calculate dynamic 2027 SALT cap with high-income phase-down
const getEffectiveSaltCap = (agi) => {
    if (agi <= SALT_PHASEOUT_START_MFJ) return SALT_CAP_BASE;
    const reduction = (agi - SALT_PHASEOUT_START_MFJ) * 0.30;
    return Math.max(SALT_CAP_FLOOR, SALT_CAP_BASE - reduction);
};

const calculateTax = (income, brackets) => {
    let tax = 0;
    let remainingIncome = income;
    for (const bracket of brackets) {
        if (remainingIncome <= 0) break;
        const taxableInBracket = Math.min(remainingIncome, bracket.max - (bracket.min > 0 ? bracket.min - 1 : 0));
        if (taxableInBracket > 0) {
            tax += taxableInBracket * bracket.rate;
            remainingIncome -= taxableInBracket;
        }
    }
    return tax;
};

const calculateMonthlyPI = (amount, rate) => {
    if (!amount || !rate) return 0;
    const monthlyRate = rate / 100 / 12;
    const numberOfPayments = 30 * 12;
    return amount * (monthlyRate * Math.pow(1 + monthlyRate, numberOfPayments)) / (Math.pow(1 + monthlyRate, numberOfPayments) - 1);
};

const calculateMonthlyHousingCost = (amount, rate, propTax, insurance) => {
    const principalAndInterest = calculateMonthlyPI(amount, rate);
    const monthlyPropTax = (propTax || 0) / 12;
    const monthlyInsurance = (insurance || 0) / 12;
    return principalAndInterest + monthlyPropTax + monthlyInsurance;
};

function getInterestSchedule({ amount, annualRate, years = 10, armResetYear = 6, armResetDelta = 0 }) {
    if (!amount || !annualRate) return [];
    const totalMonths = 30 * 12;
    let currentRate = annualRate;
    let r = currentRate / 100 / 12;
    let monthlyPayment = amount * (r * Math.pow(1 + r, totalMonths)) / (Math.pow(1 + r, totalMonths) - 1);
    let balance = amount;
    let yearInterest = Array(years).fill(0);

    for (let i = 0; i < years * 12 && balance > 0; i++) {
        const currentYear = Math.floor(i / 12) + 1;
        if (armResetDelta !== 0 && currentYear === armResetYear && i % 12 === 0) {
            currentRate = Math.max(0.5, annualRate + armResetDelta);
            r = currentRate / 100 / 12;
            const remainingMonths = totalMonths - i;
            monthlyPayment = balance * (r * Math.pow(1 + r, remainingMonths)) / (Math.pow(1 + r, remainingMonths) - 1);
        }
        const interest = balance * r;
        const yearIdx = Math.floor(i / 12);
        if (yearIdx < years) yearInterest[yearIdx] += interest;
        const principal = monthlyPayment - interest;
        balance -= principal;
    }
    return yearInterest.map((interest, idx) => ({ year: idx + 1, interest }));
}

const formatCurrency = (value, digits = 0) => {
    if (typeof value !== 'number' || isNaN(value)) return '$0';
    return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits });
};

function solveYearsToFI({ currentAssets, annualContribution, rate, targetAssets }) {
    const assetsNow = Number(currentAssets) || 0;
    const target = Number(targetAssets) || 0;
    if (assetsNow >= target) return 0;
    if (rate > 0) {
        const val1 = target * rate + annualContribution;
        const val2 = assetsNow * rate + annualContribution;
        if (val1 > 0 && val2 > 0) {
            const yrs = Math.log(val1 / val2) / Math.log(1 + rate);
            return (yrs > 100 || yrs < 0 || !isFinite(yrs)) ? Infinity : yrs;
        }
        return Infinity;
    }
    if (annualContribution > 0) {
        const yrs = (target - assetsNow) / annualContribution;
        return (yrs > 100 || yrs < 0 || !isFinite(yrs)) ? Infinity : yrs;
    }
    return Infinity;
}

function calcMonthlyTakeHomeDelta({
    newDeduction,
    agi,
    totalIncome,
    shortTermGains,
    longTermGains,
    k401Ded,
    hsaDed,
    medicalDed,
    ficaTax,
    stateTax,
    sdiTax,
    localTax,
}) {
    const newFedTaxableIncome = Math.max(0, agi - newDeduction);
    const ordinaryIncome = Math.max(0, newFedTaxableIncome - longTermGains);
    const newOrdinaryTax = calculateTax(ordinaryIncome, FEDERAL_BRACKETS_MFJ);

    let remainingLTCG = longTermGains;
    const zeroRateMax = LTCG_BRACKETS_MFJ[0].max;
    const fifteenRateMax = LTCG_BRACKETS_MFJ[1].max;
    const taxableAtZero = Math.min(remainingLTCG, Math.max(0, zeroRateMax - ordinaryIncome));
    remainingLTCG -= taxableAtZero;
    const taxableAtFifteen = Math.min(remainingLTCG, Math.max(0, fifteenRateMax - Math.max(zeroRateMax, ordinaryIncome)));
    let newCapitalGainsTax = taxableAtFifteen * 0.15;
    remainingLTCG -= taxableAtFifteen;
    if (remainingLTCG > 0) {
        newCapitalGainsTax += remainingLTCG * 0.20;
    }

    const netInvestmentIncome = shortTermGains + longTermGains;
    const niitBase = Math.max(0, Math.min(netInvestmentIncome, agi - NIIT_THRESHOLD_MFJ));
    const newNiit = niitBase * NIIT_RATE;

    const newTotalFederalTax = newOrdinaryTax + newCapitalGainsTax + newNiit;
    const newTotalTaxBurden = newTotalFederalTax + ficaTax + stateTax + sdiTax + localTax;
    const newAnnualTakeHome = totalIncome - newTotalTaxBurden - k401Ded - hsaDed - medicalDed;
    return newAnnualTakeHome / 12;
}

function calcStateMonthlyTakeHomeDelta({
    origDeduction, newDeduction, stateAgi, stateTaxBrackets, localTax, sdiTax
}) {
    if (!stateTaxBrackets || stateTaxBrackets.length === 0) return 0;
    const stateTaxableIncomeOrig = Math.max(0, stateAgi - origDeduction);
    const stateTaxableIncomeNew = Math.max(0, stateAgi - newDeduction);
    const origStateTax = calculateTax(stateTaxableIncomeOrig, stateTaxBrackets) + (sdiTax || 0) + (localTax || 0);
    const newStateTax = calculateTax(stateTaxableIncomeNew, stateTaxBrackets) + (sdiTax || 0) + (localTax || 0);
    return (origStateTax - newStateTax) / 12;
}

// Apples-to-Apples Rent vs. Buy Wealth & Break-Even Engine:
// - Models total annual ownership outflows (P&I + property tax + insurance + maintenance - annual tax shield)
// - Models annual rent escalating at annualRentGrowthRate
// - Compounds initial cash (down payment + buying closing costs) AND annual cash-flow savings (buy outflow - rent outflow)
//   at opportunityReturnRate (aligned with FI portfolio return rate, default 7%)
// - Deducts selling costs + federal LTCG (15%) + NIIT (3.8% above MFJ threshold) + state capital gains tax above the $500K MFJ exclusion
function calculateHomeValueProjection({
    purchasePrice,
    mortgageAmount,
    mortgageRate,
    annualAppreciationRate,
    annualRentGrowthRate = 3,
    years,
    closingCostsBuying,
    closingCostsSelling,
    propertyTaxRate,
    insuranceAnnual,
    maintenanceRate,
    rent,
    state,
    opportunityReturnRate = 7,
    includeNiitOnGain = true,
    annualTaxShieldYear1 = 0,
    agi = 300000,
    armResetYear = 6,
    armResetDelta = 0
}) {
    const projections = [];
    const baseMonthlyRent = Number(rent) || 0;
    const downPayment = Math.max(0, purchasePrice - mortgageAmount);

    const closingCostsBuyingAmount = purchasePrice * (closingCostsBuying / 100);
    const initialInvestment = downPayment + closingCostsBuyingAmount;

    const totalMonths = 30 * 12;
    let activeRate = mortgageRate;
    let monthlyRate = activeRate / 100 / 12;
    let monthlyMortgagePI = mortgageAmount > 0 && monthlyRate > 0
        ? mortgageAmount * (monthlyRate * Math.pow(1 + monthlyRate, totalMonths)) / (Math.pow(1 + monthlyRate, totalMonths) - 1)
        : 0;

    const annualPropertyTax = purchasePrice * (propertyTaxRate / 100);
    const oppRate = (Number(opportunityReturnRate) || 0) / 100;
    const rentGrowth = (Number(annualRentGrowthRate) || 0) / 100;

    let mortgageBalance = mortgageAmount;
    let homeValue = purchasePrice;
    let totalRentPaid = 0;
    let totalHousingCost = 0;
    let cumulativeTaxShield = 0;
    let renterPortfolioValue = initialInvestment; // Renter starts by investing down payment + closing costs
    let breakEvenYear = null;

    const stateTaxBrackets = STATE_TAX_DATA[state] || [];
    const capitalGainsTaxRate = 0.15;

    for (let year = 1; year <= years; year++) {
        if (armResetDelta !== 0 && year === armResetYear && mortgageBalance > 0) {
            activeRate = Math.max(0.5, mortgageRate + armResetDelta);
            monthlyRate = activeRate / 100 / 12;
            const remainingMonths = totalMonths - ((year - 1) * 12);
            if (remainingMonths > 0) {
                monthlyMortgagePI = mortgageBalance * (monthlyRate * Math.pow(1 + monthlyRate, remainingMonths)) / (Math.pow(1 + monthlyRate, remainingMonths) - 1);
            }
        }

        // Maintenance scales with home value at start of year
        const annualMaintenance = homeValue * (maintenanceRate / 100);
        const grossAnnualHousingCost = (monthlyMortgagePI * 12) + annualPropertyTax + insuranceAnnual + annualMaintenance;

        let yearlyInterest = 0;
        let yearlyPrincipal = 0;

        for (let month = 1; month <= 12; month++) {
            if (mortgageBalance <= 0) break;
            const monthlyInterest = mortgageBalance * monthlyRate;
            yearlyInterest += monthlyInterest;
            const monthlyPrincipal = monthlyMortgagePI - monthlyInterest;
            yearlyPrincipal += monthlyPrincipal;
            mortgageBalance -= monthlyPrincipal;
        }

        // Approximate annual tax shield scaling with interest share
        const year1InterestEst = mortgageAmount * (mortgageRate / 100);
        const interestRatio = year1InterestEst > 0 ? Math.min(1.5, yearlyInterest / year1InterestEst) : 0;
        const annualTaxShield = Math.max(0, annualTaxShieldYear1 * interestRatio);
        const netAnnualHousingCost = grossAnnualHousingCost - annualTaxShield;

        // Escalating annual rent
        const annualRentThisYear = (baseMonthlyRent * 12) * Math.pow(1 + rentGrowth, year - 1);

        // Renter invests initial cash AND any annual cash-flow savings (net buy cost - rent) at opportunityReturnRate
        const annualCashFlowSavingsForRenter = netAnnualHousingCost - annualRentThisYear;
        renterPortfolioValue = renterPortfolioValue * (1 + oppRate) + annualCashFlowSavingsForRenter;

        // Appreciate home value at end of year
        homeValue = homeValue * (1 + annualAppreciationRate / 100);

        const equity = homeValue - Math.max(0, mortgageBalance);
        totalHousingCost += netAnnualHousingCost;
        cumulativeTaxShield += annualTaxShield;
        totalRentPaid += annualRentThisYear;

        const closingCostsSellingAmount = homeValue * (closingCostsSelling / 100);
        const grossGain = Math.max(0, homeValue - closingCostsSellingAmount - purchasePrice);
        const taxableGainOverExclusion = Math.max(0, grossGain - HOME_CAPITAL_GAINS_EXCLUSION_MFJ);

        let capitalGainsTax = 0;
        if (taxableGainOverExclusion > 0) {
            capitalGainsTax = taxableGainOverExclusion * capitalGainsTaxRate;
            if (includeNiitOnGain) {
                const niitEligibleGain = Math.max(0, Math.min(taxableGainOverExclusion, (agi + taxableGainOverExclusion) - NIIT_THRESHOLD_MFJ));
                capitalGainsTax += niitEligibleGain * NIIT_RATE;
            }
            if (stateTaxBrackets.length > 0) {
                const stateRate = stateTaxBrackets[stateTaxBrackets.length - 1].rate;
                capitalGainsTax += taxableGainOverExclusion * stateRate;
            }
        }

        // Net wealth if sold at end of year vs. Renter's invested portfolio
        const netProceedsFromSale = homeValue - closingCostsSellingAmount - capitalGainsTax - Math.max(0, mortgageBalance);
        const buyVsRentNetAdvantage = netProceedsFromSale - renterPortfolioValue;

        if (buyVsRentNetAdvantage >= 0 && breakEvenYear === null) {
            breakEvenYear = year;
        }

        let cagr = 0;
        if (netProceedsFromSale > initialInvestment && initialInvestment > 0 && year > 0) {
            cagr = (Math.pow(netProceedsFromSale / initialInvestment, 1 / year) - 1) * 100;
        }

        projections.push({
            year,
            homeValue,
            equity,
            mortgageBalance: Math.max(0, mortgageBalance),
            yearlyInterest,
            yearlyPrincipal,
            annualRentThisYear,
            netAnnualHousingCost,
            capitalGainsTax,
            netProceedsFromSale,
            totalHousingCost,
            cumulativeTaxShield,
            totalRentPaid,
            renterPortfolioValue,
            // Positive = Buying ahead of Renting; Negative = Renting ahead of Buying
            buyAdvantage: buyVsRentNetAdvantage,
            cagr
        });
    }

    return {
        projections,
        breakEvenYear: breakEvenYear || 'N/A',
        finalCAGR: projections[projections.length - 1]?.cagr || 0
    };
}

// --- Helper Components ---
const InputField = React.memo(({ label, value, onChange, placeholder, type = 'number', isRate = false, disabled = false }) => (
    <div className="w-full">
        <label className={`block text-sm font-medium mb-1 ${disabled ? 'text-gray-400' : 'text-gray-700'}`}>
            {label}
        </label>
        <div className="relative">
            {!isRate && type === 'number' && <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-500">$</span>}
            <input
                type={type}
                value={value}
                onChange={e => onChange(e.target.value)}
                placeholder={placeholder}
                disabled={disabled}
                className={`w-full pr-4 py-2 border border-gray-300 rounded-md shadow-sm focus:ring-indigo-500 focus:border-indigo-500 transition ${disabled ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-gray-50'} ${!isRate && type === 'number' ? 'pl-7' : 'pl-3'}`}
            />
            {isRate && <span className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500">%</span>}
        </div>
    </div>
));

const StateCheckbox = React.memo(({ state, isSelected, onChange }) => (
    <label className="flex items-center space-x-2 p-2 rounded-md hover:bg-gray-100 cursor-pointer">
        <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onChange(state)}
            className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
        />
        <span className="text-sm font-medium text-gray-800">{state}</span>
    </label>
));

const TabButton = ({ label, isActive, onClick }) => (
    <button
        onClick={onClick}
        className={`px-3 sm:px-4 py-2 text-sm font-semibold rounded-t-lg border-b-2 transition-colors duration-200
      ${isActive
                ? 'text-indigo-600 border-indigo-600 bg-white'
                : 'text-gray-500 border-transparent hover:text-gray-700 hover:border-gray-300'
            }`
        }
    >
        {label}
    </button>
);

// --- AnalysisCharts Component ---
const AnalysisCharts = ({ resultsByState, selectedStates, globalMode }) => {
    const [baseState, setBaseState] = useState(selectedStates[0] || '');
    const [takeHomeDeltaView, setTakeHomeDeltaView] = useState('monthly');
    const [netCashDeltaView, setNetCashDeltaView] = useState('monthly');

    useEffect(() => {
        if (!selectedStates.includes(baseState) && selectedStates.length > 0) {
            setBaseState(selectedStates[0]);
        }
    }, [selectedStates, baseState]);

    const getModeMetric = useCallback((state, key) => {
        const res = resultsByState[state];
        if (!res) return 0;
        if (globalMode === 'rent') {
            if (key === 'monthlyTakeHome') return res.rent?.monthlyTakeHome || 0;
            if (key === 'annualTakeHome') return res.rent?.annualTakeHome || 0;
            if (key === 'monthlyNetSavings') return res.rent?.monthlyNetSavings || 0;
        }
        return res[key] || 0;
    }, [resultsByState, globalMode]);

    const takeHomeDeltaData = selectedStates.map(state => {
        const key = takeHomeDeltaView === 'monthly' ? 'monthlyTakeHome' : 'annualTakeHome';
        const baseValue = getModeMetric(baseState, key);
        const stateValue = getModeMetric(state, key);
        return { name: STATE_ABBREVIATIONS[state] || state, Delta: stateValue - baseValue };
    });

    const netSavingsDeltaData = selectedStates.map(state => {
        const baseMonthly = getModeMetric(baseState, 'monthlyNetSavings');
        const stateMonthly = getModeMetric(state, 'monthlyNetSavings');
        const baseValue = netCashDeltaView === 'monthly' ? baseMonthly : baseMonthly * 12;
        const stateValue = netCashDeltaView === 'monthly' ? stateMonthly : stateMonthly * 12;
        return { name: STATE_ABBREVIATIONS[state] || state, Delta: stateValue - baseValue };
    });

    const renderCustomBarLabel = ({ x, y, width, height, value }) => {
        const yPos = value >= 0 ? y - 5 : y + height + 15;
        const color = value >= 0 ? '#16a34a' : '#dc2626';
        return (
            <text x={x + width / 2} y={yPos} fill={color} textAnchor="middle" dy={0} fontSize={12} fontWeight="bold">
                {formatCurrency(value)}
            </text>
        );
    };

    return (
        <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
            <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 border-b pb-3 mb-6">
                Scenario Analysis ({globalMode === 'rent' ? 'Rent Mode' : 'Buy Mode'})
            </h2>
            <div className="flex justify-center items-center gap-2 mb-6 text-sm">
                <label htmlFor="baseStateSelect" className="text-gray-600 font-medium">Compare Against:</label>
                <select id="baseStateSelect" value={baseState} onChange={(e) => setBaseState(e.target.value)} className="p-1 border border-gray-300 rounded-md bg-white">
                    {selectedStates.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-end">
                <div>
                    <h3 className="text-lg sm:text-xl font-semibold text-center mb-2">Net Savings Delta</h3>
                    <div className="flex justify-center items-center gap-4 mb-4 text-sm">
                        <div className="inline-flex rounded-md shadow-sm">
                            <button onClick={() => setNetCashDeltaView('monthly')} className={`px-3 py-1 text-xs font-medium rounded-l-lg border ${netCashDeltaView === 'monthly' ? 'bg-indigo-500 text-white' : 'bg-white text-gray-600'}`}>Monthly</button>
                            <button onClick={() => setNetCashDeltaView('annual')} className={`px-3 py-1 text-xs font-medium rounded-r-lg border ${netCashDeltaView === 'annual' ? 'bg-indigo-500 text-white' : 'bg-white text-gray-600'}`}>Annual</button>
                        </div>
                    </div>
                    <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={netSavingsDeltaData} margin={{ top: 20, right: 20, left: -10, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" />
                            <XAxis dataKey="name" />
                            <YAxis tickFormatter={(value) => formatCurrency(value)} />
                            <Tooltip formatter={(value) => formatCurrency(value)} />
                            <ReferenceLine y={0} stroke="#000" />
                            <Bar dataKey="Delta" fill="#8884d8">
                                <LabelList dataKey="Delta" content={renderCustomBarLabel} />
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
                <div>
                    <h3 className="text-lg sm:text-xl font-semibold text-center mb-2">Take-Home Pay Delta</h3>
                    <div className="flex justify-center items-center gap-4 mb-4 text-sm">
                        <div className="inline-flex rounded-md shadow-sm">
                            <button onClick={() => setTakeHomeDeltaView('monthly')} className={`px-3 py-1 text-xs font-medium rounded-l-lg border ${takeHomeDeltaView === 'monthly' ? 'bg-indigo-500 text-white' : 'bg-white text-gray-600'}`}>Monthly</button>
                            <button onClick={() => setTakeHomeDeltaView('annual')} className={`px-3 py-1 text-xs font-medium rounded-r-lg border ${takeHomeDeltaView === 'annual' ? 'bg-indigo-500 text-white' : 'bg-white text-gray-600'}`}>Annual</button>
                        </div>
                    </div>
                    <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={takeHomeDeltaData} margin={{ top: 20, right: 20, left: -10, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" />
                            <XAxis dataKey="name" />
                            <YAxis tickFormatter={(value) => formatCurrency(value)} />
                            <Tooltip formatter={(value) => formatCurrency(value)} />
                            <ReferenceLine y={0} stroke="#000" />
                            <Bar dataKey="Delta" fill="#82ca9d">
                                <LabelList dataKey="Delta" content={renderCustomBarLabel} />
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>
        </div>
    );
};

// --- Cash Flow Analysis Component ---
const CAR_SUB_CATEGORIES = [
    { key: 'Car Payment (P&I)', label: 'Car Payment (P&I)' },
    { key: 'Auto Insurance', label: 'Auto Insurance' },
    { key: 'Gas / Charging', label: 'Gas / Charging' },
    { key: 'Registration & Taxes', label: 'Registration & Taxes' },
    { key: 'Car Maintenance & Repairs', label: 'Car Maintenance & Repairs' },
];

const GENERAL_EXPENSE_CATEGORIES = [
    'Utilities',
    'Food',
    'Subscriptions & Credit Card Fees',
    'Shopping',
    'Childcare',
    'Entertainment',
    'Travel',
    'Other'
];

const getStateCarTotal = (stateCashFlow = {}) => {
    const subSum = CAR_SUB_CATEGORIES.reduce((sum, sub) => sum + (Number(stateCashFlow[sub.key]) || 0), 0);
    // Backward compatibility if legacy 'Car P&I' exists without sub-items populated
    const legacyCar = (subSum === 0 && stateCashFlow['Car P&I']) ? (Number(stateCashFlow['Car P&I']) || 0) : 0;
    return subSum + legacyCar;
};

const getStateTotalLivingExpenses = (stateCashFlow = {}) => {
    const generalSum = GENERAL_EXPENSE_CATEGORIES.reduce((sum, cat) => sum + (Number(stateCashFlow[cat]) || 0), 0);
    return generalSum + getStateCarTotal(stateCashFlow);
};

const CashFlowAnalysis = ({ selectedStates, resultsByState, cashFlowInputs, handleCashFlowInputChange, selectedScenario, onUpdateScenario, globalMode }) => {
    const [carExpanded, setCarExpanded] = useState(true);
    const isRentActive = globalMode === 'rent';

    return (
        <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 mb-6">
                <div>
                    <h2 className="text-xl sm:text-2xl font-semibold text-gray-800">
                        Cash Flow Analysis ({isRentActive ? 'Rent Mode Active' : 'Buy Mode Active'})
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                        {isRentActive
                            ? 'Showing Rent net cash after rent (no mortgage or Buy maintenance reserve deducted) while preserving your Buy numbers.'
                            : 'Showing Buy net cash after PITI and Buy maintenance reserve while also showing Rent savings below.'}
                    </p>
                </div>
                {selectedScenario && (
                    <button
                        onClick={onUpdateScenario}
                        className="px-3 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-md hover:bg-indigo-700 transition"
                    >
                        Save Cash Flow to "{selectedScenario}"
                    </button>
                )}
            </div>
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Metric</th>
                            {selectedStates.map(state => <th key={state} className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">{state}</th>)}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        <tr className="bg-gray-100">
                            <td className="px-4 py-3 font-semibold text-sm">
                                {isRentActive ? 'Net Cash After Housing (Rent)' : 'Net Cash After Housing (Buy PITI)'}
                            </td>
                            {selectedStates.map(state => (
                                <td key={state} className="px-4 py-3 text-right font-mono font-semibold text-sm">
                                    {formatCurrency(isRentActive ? resultsByState[state]?.rent?.monthlyNetCash : resultsByState[state]?.monthlyNetCash)}
                                </td>
                            ))}
                        </tr>
                        {!isRentActive && (
                            <tr className="bg-amber-50/70">
                                <td className="px-4 py-2 font-medium text-sm text-amber-900">Home Maintenance Reserve (Buy Only)</td>
                                {selectedStates.map(state => <td key={state} className="px-4 py-2 text-right font-mono text-sm text-amber-900">-{formatCurrency(resultsByState[state]?.monthlyMaintenance || 0)}</td>)}
                            </tr>
                        )}

                        {/* Collapsible Car Expense Group */}
                        <tr className="bg-slate-50">
                            <td className="px-4 py-2.5 text-sm font-semibold text-gray-800">
                                <button
                                    type="button"
                                    onClick={() => setCarExpanded(prev => !prev)}
                                    className="mr-2 text-indigo-600 font-mono text-xs"
                                >
                                    {carExpanded ? '[-]' : '[+]'}
                                </button>
                                Car (Total)
                            </td>
                            {selectedStates.map(state => (
                                <td key={state} className="px-4 py-2.5 text-right font-mono text-sm font-semibold text-gray-800">
                                    {formatCurrency(getStateCarTotal(cashFlowInputs[state]))}
                                </td>
                            ))}
                        </tr>
                        {carExpanded && CAR_SUB_CATEGORIES.map(sub => (
                            <tr key={sub.key} className="bg-slate-50/40">
                                <td className="pl-10 pr-4 py-2 text-xs text-gray-600">{sub.label}</td>
                                {selectedStates.map(state => {
                                    const val = cashFlowInputs[state]?.[sub.key] ?? (sub.key === 'Car Payment (P&I)' ? (cashFlowInputs[state]?.['Car P&I'] ?? '') : '');
                                    return (
                                        <td key={state} className="px-4 py-1.5">
                                            <div className="relative">
                                                <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 text-xs">$</span>
                                                <input
                                                    type="number"
                                                    value={val}
                                                    onChange={e => handleCashFlowInputChange(state, sub.key, e.target.value)}
                                                    className="w-full text-right pr-2 pl-5 py-1 text-xs bg-white border border-gray-300 rounded-md shadow-sm"
                                                    placeholder="0"
                                                />
                                            </div>
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}

                        {GENERAL_EXPENSE_CATEGORIES.map(cat => (
                            <tr key={cat}>
                                <td className="px-4 py-3 text-sm">{cat}</td>
                                {selectedStates.map(state => (
                                    <td key={state} className="px-4 py-2">
                                        <div className="relative">
                                            <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span>
                                            <input
                                                type="number"
                                                value={cashFlowInputs[state]?.[cat] ?? ''}
                                                onChange={e => handleCashFlowInputChange(state, cat, e.target.value)}
                                                className="w-full text-right pr-2 pl-5 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm"
                                                placeholder="0"
                                            />
                                        </div>
                                    </td>
                                ))}
                            </tr>
                        ))}
                        <tr className="bg-gray-100">
                            <td className="px-4 py-3 font-semibold text-sm">Total Monthly Living Expenses (Excl. Home Maint.)</td>
                            {selectedStates.map(state => <td key={state} className="px-4 py-3 text-right font-mono font-semibold text-sm text-red-600">{formatCurrency(resultsByState[state]?.totalMonthlyExpenses)}</td>)}
                        </tr>
                        <tr className={isRentActive ? 'bg-blue-50' : 'bg-green-100'}>
                            <td className={`px-4 py-3 font-bold text-sm ${isRentActive ? 'text-blue-800' : 'text-green-800'}`}>
                                {isRentActive ? 'Final Monthly Net Savings (Active: Rent)' : 'Final Monthly Net Savings (Active: Buy, Incl. Maint.)'}
                            </td>
                            {selectedStates.map(state => (
                                <td key={state} className={`px-4 py-3 text-right font-mono font-bold text-sm ${isRentActive ? 'text-blue-800' : 'text-green-800'}`}>
                                    {formatCurrency(isRentActive ? resultsByState[state]?.rent?.monthlyNetSavings : resultsByState[state]?.monthlyNetSavings)}
                                </td>
                            ))}
                        </tr>
                        <tr className={isRentActive ? 'bg-green-50/70' : 'bg-blue-50/70'}>
                            <td className="px-4 py-2.5 font-medium text-xs text-gray-700">
                                {isRentActive ? 'Reference: Final Monthly Net Savings (Buy, Incl. Maint.)' : 'Reference: Final Monthly Net Savings (Rent)'}
                            </td>
                            {selectedStates.map(state => (
                                <td key={state} className="px-4 py-2.5 text-right font-mono text-xs text-gray-700">
                                    {formatCurrency(isRentActive ? resultsByState[state]?.monthlyNetSavings : resultsByState[state]?.rent?.monthlyNetSavings)}
                                </td>
                            ))}
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    );
};

// --- Retirement & Financial Independence Analysis Component ---
const RetirementAnalysis = ({
    resultsByState,
    selectedStates,
    stateInputs,
    closingCostsBuying,
    retirementInputs,
    handleRetirementInputChange,
    preTaxAnnualSavings,
    globalMode,
    onSetGlobalMode
}) => {
    const { portfolioGrowthRate, currentAge, retirementAge, currentAssets, baseAnnualSavings, fiNumber, swr, useExactCashFlowSavings = true } = retirementInputs;
    const { setPortfolioGrowthRate, setCurrentAge, setRetirementAge, setCurrentAssets, setBaseAnnualSavings, setFiNumber, setSwr, setUseExactCashFlowSavings } = handleRetirementInputChange;

    const [baseState, setBaseState] = useState(selectedStates[0] || '');
    const [deductDownPaymentInBuy, setDeductDownPaymentInBuy] = useState(true);
    const [includePreTaxInFI, setIncludePreTaxInFI] = useState(true);

    const housingScenarioMode = globalMode;

    useEffect(() => {
        if (!selectedStates.includes(baseState) && selectedStates.length > 0) {
            setBaseState(selectedStates[0]);
        }
    }, [selectedStates, baseState]);

    const yearsToProject = useMemo(() => Math.max(0, Number(retirementAge) - Number(currentAge)), [retirementAge, currentAge]);

    const getEffectiveAssetsForStateAndMode = useCallback((state, mode) => {
        if (mode === 'buy' && deductDownPaymentInBuy) {
            return getEffectiveFIAssetsForMode({
                currentAssets,
                mode: 'buy',
                stateInput: stateInputs[state] || {},
                closingCostsBuying
            });
        }
        return getEffectiveFIAssetsForMode({
            currentAssets,
            mode: 'rent',
            stateInput: stateInputs[state] || {},
            closingCostsBuying
        });
    }, [currentAssets, deductDownPaymentInBuy, stateInputs, closingCostsBuying]);

    const getStateAnnualNetSavingsForMode = useCallback((state, mode) => {
        if (!resultsByState[state]) return 0;
        const monthlySavings = mode === 'rent'
            ? (resultsByState[state].rent?.monthlyNetSavings || 0)
            : (resultsByState[state].monthlyNetSavings || 0);
        return monthlySavings * 12;
    }, [resultsByState]);

    const getStateAnnualNetSavings = useCallback((state) => {
        return getStateAnnualNetSavingsForMode(state, housingScenarioMode);
    }, [getStateAnnualNetSavingsForMode, housingScenarioMode]);

    const projectionData = useMemo(() => {
        if (!baseState || !resultsByState[baseState]) return [];

        const baseAnnualNetSavings = getStateAnnualNetSavings(baseState);

        return selectedStates.map(state => {
            if (!resultsByState[state]) return null;

            const stateAnnualNetSavings = getStateAnnualNetSavings(state);
            const annualDifference = stateAnnualNetSavings - baseAnnualNetSavings;

            const rate = portfolioGrowthRate / 100;
            let futureValue = 0;
            let futureValueChartData = [];
            for (let i = 1; i <= yearsToProject; i++) {
                futureValue = (futureValue + annualDifference) * (1 + rate);
                futureValueChartData.push({ year: Number(currentAge) + i, value: futureValue });
            }

            return {
                state,
                annualDifference,
                futureValue,
                chartData: futureValueChartData,
            };
        }).filter(Boolean);
    }, [resultsByState, baseState, portfolioGrowthRate, currentAge, yearsToProject, selectedStates, getStateAnnualNetSavings]);

    const backsolverCalculations = useMemo(() => {
        if (!baseState || !resultsByState[baseState]) return { table: [], chart: [] };

        const rate = portfolioGrowthRate / 100;
        const targetAssets = Number(fiNumber);
        const baseStateAnnualNetSavings = getStateAnnualNetSavings(baseState);
        const preTaxContribution = includePreTaxInFI ? preTaxAnnualSavings : 0;

        let maxYears = 0;
        const rawRows = [];

        for (const state of selectedStates) {
            const stateAnnualNetSavings = getStateAnnualNetSavings(state);
            const cashDelta = stateAnnualNetSavings - baseStateAnnualNetSavings;

            const totalAnnualContribution = useExactCashFlowSavings
                ? stateAnnualNetSavings + preTaxContribution
                : Number(baseAnnualSavings) + preTaxContribution + cashDelta;

            const activeAssetInfo = getEffectiveAssetsForStateAndMode(state, housingScenarioMode);

            const years = solveYearsToFI({
                currentAssets: activeAssetInfo.effectiveAssets,
                annualContribution: totalAnnualContribution,
                rate,
                targetAssets
            });

            const buyAssetInfo = getEffectiveAssetsForStateAndMode(state, 'buy');
            const buyAnnualSavings = getStateAnnualNetSavingsForMode(state, 'buy');
            const baseBuyAnnualSavings = getStateAnnualNetSavingsForMode(baseState, 'buy');
            const buyContrib = useExactCashFlowSavings
                ? buyAnnualSavings + preTaxContribution
                : Number(baseAnnualSavings) + preTaxContribution + (buyAnnualSavings - baseBuyAnnualSavings);
            const buyYears = solveYearsToFI({ currentAssets: buyAssetInfo.effectiveAssets, annualContribution: buyContrib, rate, targetAssets });

            const rentAssetInfo = getEffectiveAssetsForStateAndMode(state, 'rent');
            const rentAnnualSavings = getStateAnnualNetSavingsForMode(state, 'rent');
            const baseRentAnnualSavings = getStateAnnualNetSavingsForMode(baseState, 'rent');
            const rentContrib = useExactCashFlowSavings
                ? rentAnnualSavings + preTaxContribution
                : Number(baseAnnualSavings) + preTaxContribution + (rentAnnualSavings - baseRentAnnualSavings);
            const rentYears = solveYearsToFI({ currentAssets: rentAssetInfo.effectiveAssets, annualContribution: rentContrib, rate, targetAssets });

            const rentMinusBuyYears = (isFinite(buyYears) && isFinite(rentYears)) ? (rentYears - buyYears) : null;

            if (isFinite(years)) {
                maxYears = Math.max(maxYears, Math.ceil(years));
            }
            rawRows.push({
                state,
                startingAssetsUsed: activeAssetInfo.effectiveAssets,
                upfrontCashUsed: activeAssetInfo.totalUpfrontCashUsed,
                downPaymentDeducted: activeAssetInfo.downPaymentDeducted,
                closingCostsDeducted: activeAssetInfo.closingCostsDeducted,
                years,
                buyYears,
                rentYears,
                rentMinusBuyYears,
                totalAnnualContribution,
                cashDelta,
                stateAnnualNetSavings
            });
        }

        const baseRow = rawRows.find(r => r.state === baseState);
        const baseYears = baseRow ? baseRow.years : Infinity;

        const tableData = rawRows.map(row => ({
            ...row,
            yearsDeltaVsBase: (isFinite(row.years) && isFinite(baseYears)) ? (row.years - baseYears) : null
        }));

        maxYears = Math.min(maxYears + 2, 50);

        const chartData = tableData.map(({ state, startingAssetsUsed, totalAnnualContribution }) => {
            let series = [{ age: Number(currentAge), value: startingAssetsUsed }];
            let assets = startingAssetsUsed;
            for (let i = 1; i <= maxYears; i++) {
                assets = assets * (1 + rate) + totalAnnualContribution;
                series.push({ age: Number(currentAge) + i, value: assets });
                if (assets > targetAssets) break;
            }
            return { state, data: series };
        });

        return { table: tableData, chart: chartData, maxYears };
    }, [resultsByState, selectedStates, currentAssets, fiNumber, portfolioGrowthRate, baseAnnualSavings, baseState, currentAge, getStateAnnualNetSavings, getStateAnnualNetSavingsForMode, getEffectiveAssetsForStateAndMode, housingScenarioMode, includePreTaxInFI, preTaxAnnualSavings, useExactCashFlowSavings]);

    if (selectedStates.length < 1) {
        return (
            <div className="bg-white p-6 rounded-xl shadow-lg border border-gray-200">
                <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 mb-4">Retirement & FI Projection</h2>
                <p className="text-gray-600">Please select at least one state to run retirement calculations.</p>
            </div>
        );
    }

    const annualRetirementIncome = Number(fiNumber) * (swr / 100);
    const activeBenchAssetInfo = getEffectiveAssetsForStateAndMode(baseState, housingScenarioMode);

    return (
        <div className="space-y-8">
            {/* Shared Controls Banner */}
            <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-200 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <label htmlFor="baseStateSelectRetire" className="text-sm font-semibold text-indigo-900">Benchmark State:</label>
                    <select id="baseStateSelectRetire" value={baseState} onChange={(e) => setBaseState(e.target.value)} className="p-1.5 text-sm border border-indigo-300 rounded-md bg-white font-medium">
                        {selectedStates.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                </div>

                <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-indigo-900">Global Housing Mode:</span>
                    <div className="inline-flex rounded-md shadow-sm">
                        <button
                            onClick={() => onSetGlobalMode('buy')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-l-md border ${housingScenarioMode === 'buy' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300'}`}
                        >
                            Buy (PITI + Maint)
                        </button>
                        <button
                            onClick={() => onSetGlobalMode('rent')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-r-md border ${housingScenarioMode === 'rent' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300'}`}
                        >
                            Rent
                        </button>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center space-x-2 cursor-pointer text-sm text-indigo-900 font-medium">
                        <input
                            type="checkbox"
                            checked={deductDownPaymentInBuy}
                            onChange={(e) => setDeductDownPaymentInBuy(e.target.checked)}
                            className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Deduct Down Pmt + Closing in Buy FI</span>
                    </label>

                    <label className="flex items-center space-x-2 cursor-pointer text-sm text-indigo-900 font-medium">
                        <input
                            type="checkbox"
                            checked={useExactCashFlowSavings}
                            onChange={(e) => setUseExactCashFlowSavings(e.target.checked)}
                            className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Use Exact Cash Flow Tab Net Savings</span>
                    </label>

                    <label className="flex items-center space-x-2 cursor-pointer text-sm text-indigo-900 font-medium">
                        <input
                            type="checkbox"
                            checked={includePreTaxInFI}
                            onChange={(e) => setIncludePreTaxInFI(e.target.checked)}
                            className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Include 401(k) + HSA ({formatCurrency(preTaxAnnualSavings)}/yr)</span>
                    </label>
                </div>
            </div>

            {/* Financial Independence Backsolver */}
            <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
                <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 border-b pb-3 mb-6">
                    Financial Independence Backsolver ({housingScenarioMode === 'buy' ? 'Buy Scenario' : 'Rent Scenario'})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
                    <InputField label="Current Invested Assets (Baseline)" value={currentAssets} onChange={setCurrentAssets} />
                    <InputField
                        label={useExactCashFlowSavings ? `Cash Flow Tab (${STATE_ABBREVIATIONS[baseState] || baseState})` : `Base After-Tax Savings (${STATE_ABBREVIATIONS[baseState] || baseState})`}
                        value={useExactCashFlowSavings ? Math.round(getStateAnnualNetSavings(baseState)) : baseAnnualSavings}
                        onChange={setBaseAnnualSavings}
                        disabled={useExactCashFlowSavings}
                    />
                    <InputField label="FI Target Net Worth" value={fiNumber} onChange={setFiNumber} />
                    <InputField label="Real Growth Rate" value={portfolioGrowthRate} onChange={setPortfolioGrowthRate} isRate={true} />
                    <InputField label="Safe Withdrawal Rate" value={swr} onChange={setSwr} isRate={true} />
                </div>

                {housingScenarioMode === 'buy' && deductDownPaymentInBuy && (
                    <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950">
                        <b>Starting FI Assets Applied ({STATE_ABBREVIATIONS[baseState] || baseState} Buy):</b>{' '}
                        <b>{formatCurrency(activeBenchAssetInfo.effectiveAssets)}</b>{' '}
                        ({formatCurrency(Number(currentAssets) || 0)} starting assets −{' '}
                        {formatCurrency(activeBenchAssetInfo.downPaymentDeducted)} down payment −{' '}
                        {formatCurrency(activeBenchAssetInfo.closingCostsDeducted)} closing costs at {closingCostsBuying}%).
                    </div>
                )}

                <div className="overflow-x-auto mt-6">
                    <table className="min-w-full divide-y divide-gray-200">
                        <thead className="bg-gray-50">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">State</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Starting FI Assets Used</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Total Annual FI Savings</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Years to FI ({housingScenarioMode === 'rent' ? 'Rent' : 'Buy'})</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Work Time vs. {STATE_ABBREVIATIONS[baseState] || baseState}</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Buy vs. Rent FI Delta</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Age at FI</th>
                                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Annual Income at FI</th>
                            </tr>
                        </thead>
                        <tbody className="bg-white divide-y divide-gray-200">
                            {backsolverCalculations.table.map(res => {
                                const isBase = res.state === baseState;
                                const delta = res.yearsDeltaVsBase;
                                const rbDelta = res.rentMinusBuyYears;
                                return (
                                    <tr key={res.state} className={isBase ? 'bg-indigo-50/60 font-medium' : ''}>
                                        <td className="px-4 py-4 whitespace-nowrap text-sm font-semibold text-gray-900">
                                            {res.state} {isBase && <span className="ml-1 text-xs text-indigo-600 font-normal">(Base)</span>}
                                        </td>
                                        <td className="px-4 py-4 whitespace-nowrap text-sm text-right font-mono">
                                            {formatCurrency(res.startingAssetsUsed)}
                                            {housingScenarioMode === 'buy' && deductDownPaymentInBuy && res.upfrontCashUsed > 0 && (
                                                <span className="block text-[11px] text-amber-800">(-{formatCurrency(res.upfrontCashUsed)} cash)</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-4 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(res.totalAnnualContribution)}</td>
                                        <td className="px-4 py-4 whitespace-nowrap text-sm text-right font-mono font-bold">
                                            {isFinite(res.years) ? `${res.years.toFixed(1)} yrs` : 'Never'}
                                        </td>
                                        <td className={`px-4 py-4 whitespace-nowrap text-sm text-right font-mono font-bold ${isBase ? 'text-gray-500' : delta < 0 ? 'text-green-600' : delta > 0 ? 'text-red-600' : 'text-gray-600'}`}>
                                            {isBase
                                                ? 'Baseline'
                                                : delta === null
                                                    ? 'N/A'
                                                    : delta < 0
                                                        ? `${Math.abs(delta).toFixed(1)} yrs sooner`
                                                        : delta > 0
                                                            ? `+${delta.toFixed(1)} yrs longer`
                                                            : '0.0 yrs'}
                                        </td>
                                        <td className={`px-4 py-4 whitespace-nowrap text-sm text-right font-mono ${rbDelta === null ? 'text-gray-400' : rbDelta < 0 ? 'text-blue-700' : rbDelta > 0 ? 'text-amber-800' : 'text-gray-600'}`}>
                                            {rbDelta === null
                                                ? 'N/A'
                                                : rbDelta < 0
                                                    ? `Rent ${Math.abs(rbDelta).toFixed(1)}y faster`
                                                    : rbDelta > 0
                                                        ? `Buy ${rbDelta.toFixed(1)}y faster`
                                                        : 'Tie (0.0y)'}
                                        </td>
                                        <td className="px-4 py-4 whitespace-nowrap text-sm text-right font-mono">
                                            {isFinite(res.years) ? (Number(currentAge) + res.years).toFixed(1) : 'N/A'}
                                        </td>
                                        <td className="px-4 py-4 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(annualRetirementIncome)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                    <p className="mt-3 text-xs text-gray-500">
                        <b>Starting FI Assets Used</b> deducts each state's down payment plus buyer closing costs when in Buy mode (with deduction enabled). <b>Buy vs. Rent FI Delta</b> compares each state's Buy FI years (after down payment/closing costs) against its Rent FI years (keeping full starting assets).
                    </p>
                </div>

                <h3 className="text-lg sm:text-xl font-semibold text-center mb-4 mt-8">Path to Financial Independence</h3>
                <ResponsiveContainer width="100%" height={380}>
                    <LineChart margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" dataKey="age" domain={['dataMin', 'dataMax']} tickFormatter={(tick) => `Age ${tick}`} allowDecimals={false} />
                        <YAxis tickFormatter={(value) => formatCurrency(value, 0)} />
                        <Tooltip formatter={(value, name) => [formatCurrency(value, 0), name]} />
                        <Legend />
                        <ReferenceLine y={Number(fiNumber)} label={{ value: `FI Target: ${formatCurrency(fiNumber)}`, position: 'insideTopLeft' }} stroke="red" strokeDasharray="3 3" />
                        {backsolverCalculations.chart.map((series, index) => (
                            <Line key={series.state} type="monotone" dataKey="value" data={series.data} name={series.state} stroke={`hsl(${index * 65}, 70%, 45%)`} strokeWidth={2.5} dot={false} />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>

            {/* Fixed-Age Wealth Delta Projection */}
            <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
                <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 border-b pb-3 mb-6">Compounded Savings Delta by Target Age</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end max-w-md">
                    <InputField label="Current Age" value={currentAge} onChange={setCurrentAge} />
                    <InputField label="Target Retirement Age" value={retirementAge} onChange={setRetirementAge} />
                </div>

                {selectedStates.length > 1 && (
                    <>
                        <h3 className="text-lg sm:text-xl font-semibold text-center mb-4 mt-8">Projected Additional Wealth vs. {baseState} by Age {retirementAge}</h3>
                        <ResponsiveContainer width="100%" height={350}>
                            <LineChart margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
                                <CartesianGrid strokeDasharray="3 3" />
                                <XAxis type="number" dataKey="year" domain={[Number(currentAge), Number(retirementAge)]} tickFormatter={(tick) => `Age ${tick}`} />
                                <YAxis tickFormatter={(value) => formatCurrency(value, 0)} />
                                <Tooltip formatter={(value) => formatCurrency(value, 0)} />
                                <Legend />
                                <ReferenceLine y={0} stroke="#000" />
                                {projectionData.map((data, index) => (
                                    <Line key={data.state} type="monotone" dataKey="value" data={data.chartData} name={`${data.state} vs ${baseState}`} stroke={`hsl(${index * 65}, 70%, 45%)`} strokeWidth={2} dot={false} />
                                ))}
                            </LineChart>
                        </ResponsiveContainer>

                        <div className="overflow-x-auto mt-6">
                            <table className="min-w-full divide-y divide-gray-200">
                                <thead className="bg-gray-50">
                                    <tr>
                                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">State</th>
                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Annual Savings Difference</th>
                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Compounded Value Delta at Age {retirementAge}</th>
                                    </tr>
                                </thead>
                                <tbody className="bg-white divide-y divide-gray-200">
                                    {projectionData.map(data => (
                                        data.state !== baseState && <tr key={data.state}>
                                            <td className="px-4 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{data.state}</td>
                                            <td className={`px-4 py-4 whitespace-nowrap text-sm text-right font-mono ${data.annualDifference > 0 ? 'text-green-600' : 'text-red-600'}`}>
                                                {formatCurrency(data.annualDifference)}
                                            </td>
                                            <td className={`px-4 py-4 whitespace-nowrap text-sm text-right font-mono ${data.futureValue > 0 ? 'text-green-600' : 'text-red-600'}`}>
                                                {formatCurrency(data.futureValue)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

// --- Home-Ownership Break-Even Analysis Component ---
const BreakEvenAnalysis = ({ resultsByState, selectedStates, stateInputs, breakEvenInputs, handleBreakEvenInputChange, armResetYear, armResetDelta }) => {
    const [activeState, setActiveState] = useState(selectedStates[0] || '');
    const [activeTimeframe, setActiveTimeframe] = useState('10');
    const [showFullTable, setShowFullTable] = useState(false);

    const {
        annualAppreciationRate,
        annualRentGrowthRate,
        closingCostsBuying,
        closingCostsSelling,
        analysisYears,
        maintenanceRate,
        opportunityReturnRate,
        includeNiitOnGain
    } = breakEvenInputs;

    const {
        setAnnualAppreciationRate,
        setAnnualRentGrowthRate,
        setClosingCostsBuying,
        setClosingCostsSelling,
        setAnalysisYears,
        setMaintenanceRate,
        setOpportunityReturnRate,
        setIncludeNiitOnGain
    } = handleBreakEvenInputChange;

    useEffect(() => {
        if (!selectedStates.includes(activeState) && selectedStates.length > 0) {
            setActiveState(selectedStates[0]);
        }
    }, [selectedStates, activeState]);

    const timeframeOptions = ['5', '10', '15', '20', '30'];

    const derivedPricing = useMemo(() => {
        const currentStateInputs = stateInputs[activeState] || {};
        const { purchasePrice, downPayment, mortgageAmount, ltv } = resolveStatePurchaseAndLoan(currentStateInputs);
        const propertyTax = Number(currentStateInputs.propertyTax) || 0;
        const effectiveTaxRate = purchasePrice > 0 ? (propertyTax / purchasePrice) * 100 : 0;

        return { mortgageAmount, downPayment, purchasePrice, propertyTax, effectiveTaxRate, ltv };
    }, [activeState, stateInputs]);

    const breakEvenAnalysis = useMemo(() => {
        if (!activeState || !resultsByState[activeState]) return null;

        const currentStateInputs = stateInputs[activeState] || {};
        const mortgageRate = Number(currentStateInputs.mortgageRate) || 0;
        const homeInsurance = Number(currentStateInputs.homeInsurance) || 0;
        const monthlyRent = Number(currentStateInputs.monthlyRent) || 0;
        const annualTaxShieldYear1 = Math.max(0, (resultsByState[activeState]?.annualTakeHome || 0) - (resultsByState[activeState]?.rent?.annualTakeHome || 0));
        const agi = resultsByState[activeState]?.agi || 0;

        return calculateHomeValueProjection({
            purchasePrice: derivedPricing.purchasePrice,
            mortgageAmount: derivedPricing.mortgageAmount,
            mortgageRate,
            annualAppreciationRate: Number(annualAppreciationRate) || 3,
            annualRentGrowthRate: Number(annualRentGrowthRate) || 0,
            years: Number(analysisYears) || 30,
            closingCostsBuying: Number(closingCostsBuying) || 2,
            closingCostsSelling: Number(closingCostsSelling) || 6,
            propertyTaxRate: derivedPricing.effectiveTaxRate,
            insuranceAnnual: homeInsurance,
            maintenanceRate: Number(maintenanceRate) || 1,
            rent: monthlyRent,
            state: activeState,
            opportunityReturnRate: Number(opportunityReturnRate) || 7,
            includeNiitOnGain: Boolean(includeNiitOnGain),
            annualTaxShieldYear1,
            agi,
            armResetYear: Number(armResetYear) || 6,
            armResetDelta: Number(armResetDelta) || 0
        });
    }, [activeState, resultsByState, stateInputs, derivedPricing, annualAppreciationRate, annualRentGrowthRate, closingCostsBuying,
        closingCostsSelling, analysisYears, maintenanceRate, opportunityReturnRate, includeNiitOnGain, armResetYear, armResetDelta]);

    const chartData = useMemo(() => {
        if (!breakEvenAnalysis) return [];
        const years = Number(activeTimeframe) || 10;

        return breakEvenAnalysis.projections
            .filter(row => row.year <= years)
            .map(row => ({
                year: row.year,
                homeValue: row.homeValue,
                equity: row.equity,
                netProceedsFromSale: row.netProceedsFromSale,
                renterPortfolioValue: row.renterPortfolioValue,
                buyAdvantage: row.buyAdvantage
            }));
    }, [breakEvenAnalysis, activeTimeframe]);

    if (selectedStates.length < 1) {
        return (
            <div className="bg-white p-6 rounded-xl shadow-lg border border-gray-200">
                <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 mb-4">Home-Ownership Break-Even Analysis</h2>
                <p className="text-gray-600">Please select at least one state to run break-even calculations.</p>
            </div>
        );
    }

    const rowAtYear10 = breakEvenAnalysis?.projections.find(r => r.year === 10);
    const rowAtFinal = breakEvenAnalysis?.projections[breakEvenAnalysis.projections.length - 1];

    return (
        <div className="space-y-8">
            <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
                <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 border-b pb-3 mb-6">Home-Ownership Break-Even Analysis (Apples-to-Apples Cash Flow)</h2>

                <div className="flex flex-col lg:flex-row gap-6 mb-6">
                    <div className="flex-1 space-y-4">
                        <div className="flex items-center gap-4 mb-4">
                            <div className="w-full">
                                <label htmlFor="activeStateSelect" className="block text-sm font-medium text-gray-700 mb-1">State to Analyze</label>
                                <select
                                    id="activeStateSelect"
                                    value={activeState}
                                    onChange={(e) => setActiveState(e.target.value)}
                                    className="w-full p-2 border border-gray-300 rounded-md bg-white"
                                >
                                    {selectedStates.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>

                            <div className="w-full">
                                <label className="block text-sm font-medium text-gray-700 mb-1">Chart Timeframe</label>
                                <div className="flex rounded-md shadow-sm">
                                    {timeframeOptions.map(option => (
                                        <button
                                            key={option}
                                            onClick={() => setActiveTimeframe(option)}
                                            className={`flex-1 px-3 py-1 text-xs font-medium border ${activeTimeframe === option
                                                ? 'bg-indigo-500 text-white'
                                                : 'bg-white text-gray-600'
                                                } ${option === timeframeOptions[0] ? 'rounded-l-md' :
                                                    option === timeframeOptions[timeframeOptions.length - 1] ? 'rounded-r-md' : ''
                                                }`}
                                        >
                                            {option} years
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <InputField label="Annual Home Appreciation (%)" value={annualAppreciationRate} onChange={setAnnualAppreciationRate} isRate={true} />
                            <InputField label="Annual Rent Growth (%)" value={annualRentGrowthRate} onChange={setAnnualRentGrowthRate} isRate={true} />
                            <InputField label="Opportunity Return Rate (Invested Cash %)" value={opportunityReturnRate} onChange={setOpportunityReturnRate} isRate={true} />
                            <InputField label="Maintenance Cost (% of value/year)" value={maintenanceRate} onChange={setMaintenanceRate} isRate={true} />
                            <InputField label="Buyer's Closing Costs (%)" value={closingCostsBuying} onChange={setClosingCostsBuying} isRate={true} />
                            <InputField label="Seller's Closing Costs (%)" value={closingCostsSelling} onChange={setClosingCostsSelling} isRate={true} />
                            <InputField label="Analysis Period (years)" value={analysisYears} onChange={setAnalysisYears} />
                            <InputField
                                label={`${activeState} Property Tax Rate (Synced from Card)`}
                                value={derivedPricing.effectiveTaxRate.toFixed(2)}
                                onChange={() => {}}
                                isRate={true}
                                disabled={true}
                            />
                        </div>
                        <label className="flex items-center space-x-2 pt-1 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={Boolean(includeNiitOnGain)}
                                onChange={(e) => setIncludeNiitOnGain(e.target.checked)}
                                className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="text-xs font-medium text-gray-700">Include 3.8% NIIT on Taxable Home Sale Gain Above $500k MFJ Exclusion</span>
                        </label>
                    </div>

                    <div className="lg:w-2/5 bg-gray-50 p-4 rounded-lg border border-gray-200">
                        <h3 className="text-lg font-semibold text-gray-800 mb-4">Analysis Summary for {activeState}</h3>
                        <div className="space-y-3">
                            <div className="flex justify-between items-center border-b pb-2">
                                <span className="text-sm font-medium text-gray-600">Purchase Price ({derivedPricing.ltv.toFixed(0)}% LTV):</span>
                                <span className="text-sm font-semibold">{formatCurrency(derivedPricing.purchasePrice)}</span>
                            </div>
                            <div className="flex justify-between items-center border-b pb-2">
                                <span className="text-sm font-medium text-gray-600">Down Payment + Loan:</span>
                                <span className="text-sm font-semibold">{formatCurrency(derivedPricing.downPayment)} / {formatCurrency(derivedPricing.mortgageAmount)}</span>
                            </div>
                            <div className="flex justify-between items-center border-b pb-2">
                                <span className="text-sm font-medium text-gray-600">Annual Property Tax ({derivedPricing.effectiveTaxRate.toFixed(2)}%):</span>
                                <span className="text-sm font-semibold">{formatCurrency(derivedPricing.propertyTax)}/yr</span>
                            </div>
                            <div className="flex justify-between items-center border-b pb-2">
                                <span className="text-sm font-medium text-gray-600">Starting Monthly Rent ({annualRentGrowthRate}%/yr):</span>
                                <span className="text-sm font-semibold">{formatCurrency(stateInputs[activeState]?.monthlyRent || 0)}/mo</span>
                            </div>
                            <div className="flex justify-between items-center border-b pb-2">
                                <span className="text-sm font-medium text-gray-600">Break-Even Point:</span>
                                <span className="text-sm font-bold text-indigo-700">
                                    {breakEvenAnalysis?.breakEvenYear === 'N/A'
                                        ? `None within ${analysisYears} yrs`
                                        : `Year ${breakEvenAnalysis?.breakEvenYear}`}
                                </span>
                            </div>
                            {rowAtYear10 && (
                                <div className="flex justify-between items-center border-b pb-2">
                                    <span className="text-sm font-medium text-gray-600">Year 10 Net Position:</span>
                                    <span className={`text-sm font-bold ${rowAtYear10.buyAdvantage >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                        {rowAtYear10.buyAdvantage >= 0
                                            ? `Buy ahead ${formatCurrency(rowAtYear10.buyAdvantage)}`
                                            : `Rent ahead ${formatCurrency(Math.abs(rowAtYear10.buyAdvantage))}`}
                                    </span>
                                </div>
                            )}
                            {rowAtFinal && (
                                <div className="flex justify-between items-center border-b pb-2">
                                    <span className="text-sm font-medium text-gray-600">Year {analysisYears} Net Position:</span>
                                    <span className={`text-sm font-bold ${rowAtFinal.buyAdvantage >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                        {rowAtFinal.buyAdvantage >= 0
                                            ? `Buy ahead ${formatCurrency(rowAtFinal.buyAdvantage)}`
                                            : `Rent ahead ${formatCurrency(Math.abs(rowAtFinal.buyAdvantage))}`}
                                    </span>
                                </div>
                            )}
                            <div className="flex justify-between items-center">
                                <span className="text-sm font-medium text-gray-600">Net Home Proceeds vs. Renter Portfolio ({analysisYears}y):</span>
                                <span className="text-sm font-semibold">
                                    {formatCurrency(rowAtFinal?.netProceedsFromSale || 0)} vs. {formatCurrency(rowAtFinal?.renterPortfolioValue || 0)}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                <h3 className="text-lg font-semibold text-gray-800 mb-4 mt-6">Break-Even Visualization ({activeTimeframe} Years)</h3>
                <ResponsiveContainer width="100%" height={400}>
                    <LineChart data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="year" label={{ value: 'Years', position: 'insideBottomRight', offset: -5 }} />
                        <YAxis tickFormatter={(value) => formatCurrency(value, 0)} />
                        <Tooltip formatter={(value) => formatCurrency(value, 0)} />
                        <Legend />
                        <ReferenceLine y={0} stroke="#000" />
                        <Line type="monotone" dataKey="homeValue" name="Home Value" stroke="#8884d8" strokeWidth={2} />
                        <Line type="monotone" dataKey="netProceedsFromSale" name="Owner Net Home Proceeds" stroke="#ff7300" strokeWidth={2} />
                        <Line type="monotone" dataKey="renterPortfolioValue" name="Renter Invested Portfolio" stroke="#2563eb" strokeWidth={2} />
                        <Line type="monotone" dataKey="buyAdvantage" name="Buy Ahead / (Rent Ahead)" stroke="#16a34a" strokeDasharray="5 5" strokeWidth={2} />
                    </LineChart>
                </ResponsiveContainer>

                <div className="mt-8">
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="text-lg font-semibold text-gray-800">Year-by-Year Breakdown</h3>
                        <button
                            onClick={() => setShowFullTable(prev => !prev)}
                            className="text-sm text-indigo-600 hover:text-indigo-800"
                        >
                            {showFullTable ? 'Show Less' : 'Show Full Table'}
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Year</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Home Value</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Net Housing Outflow</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Annual Rent</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Sale Cap Gains + NIIT</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Owner Net Proceeds</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Renter Portfolio</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Buy vs. Rent Delta</th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {breakEvenAnalysis?.projections
                                    .filter(row => showFullTable ? true : (row.year % 5 === 0 || row.year === 1 || row.year === breakEvenAnalysis.breakEvenYear))
                                    .map(row => (
                                        <tr key={row.year} className={row.year === breakEvenAnalysis.breakEvenYear ? 'bg-green-50' : ''}>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900">
                                                {row.year}{row.year === breakEvenAnalysis.breakEvenYear ? ' ⭐' : ''}
                                            </td>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(row.homeValue)}</td>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(row.netAnnualHousingCost)}</td>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(row.annualRentThisYear)}</td>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(row.capitalGainsTax)}</td>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(row.netProceedsFromSale)}</td>
                                            <td className="px-4 py-2 whitespace-nowrap text-sm text-right font-mono">{formatCurrency(row.renterPortfolioValue)}</td>
                                            <td className={`px-4 py-2 whitespace-nowrap text-sm text-right font-mono font-semibold ${row.buyAdvantage >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                                {row.buyAdvantage >= 0 ? `+${formatCurrency(row.buyAdvantage)}` : `-${formatCurrency(Math.abs(row.buyAdvantage))}`}
                                            </td>
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="mt-3 text-xs text-gray-500">
                        <b>Buy vs. Rent Delta</b> = Owner Net Home Proceeds minus Renter Invested Portfolio (compounding initial cash + annual net housing cost minus escalating rent at {opportunityReturnRate}%). Positive means Buying is ahead; negative means Renting + Investing is ahead.
                    </p>
                </div>
            </div>
        </div>
    );
};

export default function TaxCalculator() {
    const LOCAL_STORAGE_KEY = "taxScenariosV2";
    const AUTOSAVE_STORAGE_KEY = "taxScenariosV2_autosave";

    const getInitialAutosave = () => {
        try {
            return JSON.parse(localStorage.getItem(AUTOSAVE_STORAGE_KEY) || 'null');
        } catch {
            return null;
        }
    };

    const initialSaved = useMemo(() => getInitialAutosave(), []);

    const [activeView, setActiveView] = useState('comparison');
    const [globalMode, setGlobalMode] = useState(initialSaved?.globalMode ?? 'buy');
    const [showRentScenario, setShowRentScenario] = useState(initialSaved?.showRentScenario ?? true);
    const [dualEarnerFica, setDualEarnerFica] = useState(initialSaved?.dualEarnerFica ?? true);

    // Core Income & Deductions (Per-earner W-2 split so Social Security caps at $192,300 per person)
    const [income, setIncome] = useState(initialSaved?.income ?? 300000);
    const [spouseIncome, setSpouseIncome] = useState(initialSaved?.spouseIncome ?? 60000);
    const [incomeStressHaircut, setIncomeStressHaircut] = useState(initialSaved?.incomeStressHaircut ?? 0);
    const [stGains, setStGains] = useState(initialSaved?.stGains ?? 5000);
    const [ltGains, setLtGains] = useState(initialSaved?.ltGains ?? 10000);
    const [hsa, setHsa] = useState(initialSaved?.hsa ?? 9000);
    const [k401, setK401] = useState(initialSaved?.k401 ?? 51000);
    const [medicalPremiums, setMedicalPremiums] = useState(initialSaved?.medicalPremiums ?? 6000);
    const [otherItemized, setOtherItemized] = useState(initialSaved?.otherItemized ?? 5000);

    // 5/5 ARM Rate Reset Stress Test
    const [armResetYear, setArmResetYear] = useState(initialSaved?.armResetYear ?? 6);
    const [armResetDelta, setArmResetDelta] = useState(initialSaved?.armResetDelta ?? 0);

    const [selectedStates, setSelectedStates] = useState(initialSaved?.selectedStates ?? ['California', 'North Carolina', 'Texas']);
    const [stateInputs, setStateInputs] = useState(initialSaved?.stateInputs ?? DEFAULT_STATE_INPUTS);
    const [cashFlowInputs, setCashFlowInputs] = useState(initialSaved?.cashFlowInputs ?? {});
    const [retirementInputs, setRetirementInputs] = useState({ ...DEFAULT_RETIREMENT_INPUTS, ...(initialSaved?.retirementInputs || {}) });
    const [breakEvenInputs, setBreakEvenInputs] = useState({ ...DEFAULT_BREAKEVEN_INPUTS, ...(initialSaved?.breakEvenInputs || {}) });

    const [scenarioName, setScenarioName] = useState("");
    const [selectedScenario, setSelectedScenario] = useState(initialSaved?.selectedScenario ?? "");
    const [savedScenarios, setSavedScenarios] = useState({});
    const [expandedRows, setExpandedRows] = useState({});
    const [expandedSchedules, setExpandedSchedules] = useState({});
    const [selectedPreset, setSelectedPreset] = useState("");
    const fileInputRef = useRef(null);

    const getStoredScenarios = () => {
        try {
            return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '{}');
        } catch {
            return {};
        }
    };
    const saveScenarios = (scenarios) => {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(scenarios));
    };

    useEffect(() => {
        setSavedScenarios(getStoredScenarios());
    }, []);

    useEffect(() => {
        try {
            const snapshot = {
                selectedScenario, globalMode, showRentScenario, dualEarnerFica,
                income, spouseIncome, incomeStressHaircut, armResetYear, armResetDelta,
                stGains, ltGains, hsa, k401, medicalPremiums, otherItemized,
                selectedStates, stateInputs, cashFlowInputs, retirementInputs, breakEvenInputs
            };
            localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(snapshot));
        } catch {
            // Ignore storage quota errors
        }
    }, [selectedScenario, globalMode, showRentScenario, dualEarnerFica, income, spouseIncome, incomeStressHaircut, armResetYear, armResetDelta,
        stGains, ltGains, hsa, k401, medicalPremiums, otherItemized, selectedStates, stateInputs, cashFlowInputs,
        retirementInputs, breakEvenInputs]);

    const buildCurrentScenarioPayload = useCallback(() => ({
        income,
        spouseIncome,
        incomeStressHaircut,
        armResetYear,
        armResetDelta,
        stGains,
        ltGains,
        hsa,
        k401,
        medicalPremiums,
        otherItemized,
        dualEarnerFica,
        globalMode,
        showRentScenario,
        selectedStates: [...selectedStates],
        stateInputs: JSON.parse(JSON.stringify(stateInputs)),
        cashFlowInputs: JSON.parse(JSON.stringify(cashFlowInputs)),
        retirementInputs: { ...retirementInputs },
        breakEvenInputs: { ...breakEvenInputs },
    }), [income, spouseIncome, incomeStressHaircut, armResetYear, armResetDelta, stGains, ltGains, hsa, k401, medicalPremiums, otherItemized,
        dualEarnerFica, globalMode, showRentScenario, selectedStates, stateInputs, cashFlowInputs, retirementInputs, breakEvenInputs]);

    const handleSaveScenario = useCallback(() => {
        const trimmedName = scenarioName.trim();
        if (!trimmedName) {
            alert("Please enter a scenario name before clicking Save Scenario (or click Update Selected Scenario to overwrite the loaded scenario).");
            return;
        }
        const scenarioData = buildCurrentScenarioPayload();
        const updatedScenarios = { ...getStoredScenarios(), [trimmedName]: scenarioData };
        saveScenarios(updatedScenarios);
        setSavedScenarios(updatedScenarios);
        setSelectedScenario(trimmedName);
        setScenarioName("");
        alert(`Scenario "${trimmedName}" saved (including Cash Flow inputs)!`);
    }, [scenarioName, buildCurrentScenarioPayload]);

    const handleLoadScenario = useCallback((name) => {
        const scenario = savedScenarios[name];
        if (scenario) {
            setIncome(scenario.income ?? 300000);
            setSpouseIncome(scenario.spouseIncome ?? 0);
            setIncomeStressHaircut(scenario.incomeStressHaircut ?? 0);
            setArmResetYear(scenario.armResetYear ?? 6);
            setArmResetDelta(scenario.armResetDelta ?? 0);
            setStGains(scenario.stGains ?? 5000);
            setLtGains(scenario.ltGains ?? 10000);
            setHsa(scenario.hsa ?? 9000);
            setK401(scenario.k401 ?? 51000);
            setMedicalPremiums(scenario.medicalPremiums ?? 6000);
            setOtherItemized(scenario.otherItemized ?? 5000);
            setDualEarnerFica(scenario.dualEarnerFica ?? true);
            setGlobalMode(scenario.globalMode ?? 'buy');
            setShowRentScenario(scenario.showRentScenario ?? true);
            setSelectedStates(scenario.selectedStates ?? ['California', 'North Carolina', 'Texas']);
            setStateInputs(scenario.stateInputs ? JSON.parse(JSON.stringify(scenario.stateInputs)) : DEFAULT_STATE_INPUTS);
            setCashFlowInputs(scenario.cashFlowInputs ? JSON.parse(JSON.stringify(scenario.cashFlowInputs)) : {});
            setRetirementInputs(prev => ({ ...prev, ...(scenario.retirementInputs || {}) }));
            setBreakEvenInputs(prev => ({ ...prev, ...(scenario.breakEvenInputs || {}) }));
            setSelectedScenario(name);
        }
    }, [savedScenarios]);

    const handleDeleteScenario = useCallback(() => {
        if (!selectedScenario || !window.confirm(`Are you sure you want to delete the scenario "${selectedScenario}"?`)) return;
        const updatedScenarios = { ...getStoredScenarios() };
        delete updatedScenarios[selectedScenario];
        saveScenarios(updatedScenarios);
        setSavedScenarios(updatedScenarios);
        alert(`Scenario "${selectedScenario}" deleted.`);
        setSelectedScenario("");
    }, [selectedScenario]);

    const handleUpdateScenario = useCallback(() => {
        if (!selectedScenario) {
            alert("Please select a scenario to update.");
            return;
        }
        const scenarioData = buildCurrentScenarioPayload();
        const updatedScenarios = { ...getStoredScenarios(), [selectedScenario]: scenarioData };
        saveScenarios(updatedScenarios);
        setSavedScenarios(updatedScenarios);
        alert(`Scenario "${selectedScenario}" updated (including Cash Flow inputs)!`);
    }, [selectedScenario, buildCurrentScenarioPayload]);

    const handleExportJson = useCallback(() => {
        const exportPayload = {
            exportedAt: new Date().toISOString(),
            currentState: buildCurrentScenarioPayload(),
            savedScenarios: getStoredScenarios()
        };
        const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tax-fi-scenarios-2027-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
    }, [buildCurrentScenarioPayload]);

    const handleImportJson = useCallback((event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const parsed = JSON.parse(e.target?.result || '{}');
                if (parsed.savedScenarios && typeof parsed.savedScenarios === 'object') {
                    const merged = { ...getStoredScenarios(), ...parsed.savedScenarios };
                    saveScenarios(merged);
                    setSavedScenarios(merged);
                }
                if (parsed.currentState) {
                    const cs = parsed.currentState;
                    setIncome(cs.income ?? 300000);
                    setSpouseIncome(cs.spouseIncome ?? 0);
                    setIncomeStressHaircut(cs.incomeStressHaircut ?? 0);
                    setArmResetYear(cs.armResetYear ?? 6);
                    setArmResetDelta(cs.armResetDelta ?? 0);
                    setStGains(cs.stGains ?? 5000);
                    setLtGains(cs.ltGains ?? 10000);
                    setHsa(cs.hsa ?? 9000);
                    setK401(cs.k401 ?? 51000);
                    setMedicalPremiums(cs.medicalPremiums ?? 6000);
                    setOtherItemized(cs.otherItemized ?? 5000);
                    setDualEarnerFica(cs.dualEarnerFica ?? true);
                    setGlobalMode(cs.globalMode ?? 'buy');
                    setShowRentScenario(cs.showRentScenario ?? true);
                    if (Array.isArray(cs.selectedStates)) setSelectedStates(cs.selectedStates);
                    if (cs.stateInputs) setStateInputs(cs.stateInputs);
                    if (cs.cashFlowInputs) setCashFlowInputs(cs.cashFlowInputs);
                    if (cs.retirementInputs) setRetirementInputs(prev => ({ ...prev, ...cs.retirementInputs }));
                    if (cs.breakEvenInputs) setBreakEvenInputs(prev => ({ ...prev, ...cs.breakEvenInputs }));
                }
                alert("Scenarios imported successfully!");
            } catch {
                alert("Invalid JSON file format.");
            }
        };
        reader.readAsText(file);
        event.target.value = '';
    }, []);

    const handleApplySubMarketPreset = useCallback((presetKey) => {
        setSelectedPreset(presetKey);
        const preset = SUB_MARKET_PRESETS[presetKey];
        if (!preset) return;
        setSelectedStates(prev => prev.includes(preset.state) ? prev : [...prev, preset.state]);
        setStateInputs(prev => ({
            ...prev,
            [preset.state]: { ...(prev[preset.state] || {}), ...preset.values }
        }));
    }, []);

    const handleStateInputChange = useCallback((state, field, value) => {
        setStateInputs(prev => {
            const current = prev[state] || {};
            const next = { ...current, [field]: value };
            const numVal = Number(value) || 0;

            if (field === 'purchasePrice') {
                const dp = current.downPayment !== undefined && current.downPayment !== ''
                    ? (Number(current.downPayment) || 0)
                    : Math.round(numVal * 0.20);
                if (current.downPayment === undefined || current.downPayment === '') {
                    next.downPayment = dp;
                }
                next.mortgageAmount = Math.max(0, numVal - dp);
            } else if (field === 'downPayment') {
                const { purchasePrice } = resolveStatePurchaseAndLoan({ ...current, downPayment: numVal });
                next.mortgageAmount = Math.max(0, purchasePrice - numVal);
            } else if (field === 'mortgageAmount') {
                const dp = current.downPayment !== undefined && current.downPayment !== ''
                    ? (Number(current.downPayment) || 0)
                    : Math.round(numVal * 0.25);
                next.purchasePrice = Math.max(0, numVal + dp);
            }

            return { ...prev, [state]: next };
        });
    }, []);

    const handleCashFlowInputChange = useCallback((state, field, value) => {
        setCashFlowInputs(prev => {
            const stateObj = { ...(prev[state] || {}), [field]: value };
            if (field === 'Car Payment (P&I)' && stateObj['Car P&I'] !== undefined) {
                delete stateObj['Car P&I'];
            }
            return { ...prev, [state]: stateObj };
        });
    }, []);

    const handleRetirementInputChange = useMemo(() => ({
        setPortfolioGrowthRate: (val) => setRetirementInputs(p => ({ ...p, portfolioGrowthRate: val })),
        setCurrentAge: (val) => setRetirementInputs(p => ({ ...p, currentAge: val })),
        setRetirementAge: (val) => setRetirementInputs(p => ({ ...p, retirementAge: val })),
        setCurrentAssets: (val) => setRetirementInputs(p => ({ ...p, currentAssets: val })),
        setBaseAnnualSavings: (val) => setRetirementInputs(p => ({ ...p, baseAnnualSavings: val })),
        setFiNumber: (val) => setRetirementInputs(p => ({ ...p, fiNumber: val })),
        setSwr: (val) => setRetirementInputs(p => ({ ...p, swr: val })),
        setUseExactCashFlowSavings: (val) => setRetirementInputs(p => ({ ...p, useExactCashFlowSavings: val })),
    }), []);

    const handleBreakEvenInputChange = useMemo(() => ({
        setAnnualAppreciationRate: (val) => setBreakEvenInputs(p => ({ ...p, annualAppreciationRate: val })),
        setAnnualRentGrowthRate: (val) => setBreakEvenInputs(p => ({ ...p, annualRentGrowthRate: val })),
        setClosingCostsBuying: (val) => setBreakEvenInputs(p => ({ ...p, closingCostsBuying: val })),
        setClosingCostsSelling: (val) => setBreakEvenInputs(p => ({ ...p, closingCostsSelling: val })),
        setAnalysisYears: (val) => setBreakEvenInputs(p => ({ ...p, analysisYears: val })),
        setMaintenanceRate: (val) => setBreakEvenInputs(p => ({ ...p, maintenanceRate: val })),
        setOpportunityReturnRate: (val) => setBreakEvenInputs(p => ({ ...p, opportunityReturnRate: val })),
        setIncludeNiitOnGain: (val) => setBreakEvenInputs(p => ({ ...p, includeNiitOnGain: val })),
    }), []);

    const handleStateSelection = useCallback((state) => {
        setSelectedStates(prevSelectedStates => {
            const newSelectedStates = prevSelectedStates.includes(state)
                ? prevSelectedStates.filter(s => s !== state)
                : [...prevSelectedStates, state];

            if (!stateInputs[state]) {
                setStateInputs(prev => ({
                    ...prev,
                    [state]: { purchasePrice: 625000, downPayment: 125000, mortgageAmount: 500000, mortgageRate: 5.75, propertyTax: 7000, homeInsurance: 1400, localTaxRate: 0, monthlyRent: 2400, maintenanceMonthly: 520 }
                }));
            }
            return newSelectedStates;
        });
    }, [stateInputs]);

    // Per-earner W-2 wages after optional AI / career disruption haircut
    const earnerWages = useMemo(() => {
        const haircut = Math.min(100, Math.max(0, Number(incomeStressHaircut) || 0));
        const factor = 1 - haircut / 100;
        const primary = (Number(income) || 0) * factor;
        const spouse = dualEarnerFica ? (Number(spouseIncome) || 0) * factor : 0;
        return {
            primary,
            spouse,
            combined: primary + spouse
        };
    }, [income, spouseIncome, dualEarnerFica, incomeStressHaircut]);

    const effectiveGrossIncome = earnerWages.combined;

    // --- 2027 TAX CALCULATION ENGINE ---
    const resultsByState = useMemo(() => {
        const newResults = {};
        const grossIncome = effectiveGrossIncome;
        const shortTermGains = Number(stGains) || 0;
        const longTermGains = Number(ltGains) || 0;
        const hsaDed = Number(hsa) || 0;
        const k401Ded = Number(k401) || 0;
        const medicalDed = Number(medicalPremiums) || 0;
        const otherItemizedVal = Number(otherItemized) || 0;

        const totalIncome = grossIncome + shortTermGains + longTermGains;
        const aboveTheLineDeductions = k401Ded + hsaDed + medicalDed;
        const agi = totalIncome - aboveTheLineDeductions;

        // Fix #1: Per-earner Social Security cap ($192,300 per individual earner, never doubled on combined wages)
        const primarySsTax = Math.min(earnerWages.primary, SS_WAGE_BASE_2027) * 0.062;
        const spouseSsTax = dualEarnerFica ? Math.min(earnerWages.spouse, SS_WAGE_BASE_2027) * 0.062 : 0;
        const ssTax = primarySsTax + spouseSsTax;
        const medicareTax = grossIncome * 0.0145;
        const additionalMedicareTax = grossIncome > 250000 ? (grossIncome - 250000) * 0.009 : 0;
        const ficaTax = ssTax + medicareTax + additionalMedicareTax;

        const effectiveSaltCap = getEffectiveSaltCap(agi);

        selectedStates.forEach(state => {
            const currentStateInputs = stateInputs[state] || {};
            const currentCashFlowInputs = cashFlowInputs[state] || {};
            const { mortgageAmount: mortgageAmountVal } = resolveStatePurchaseAndLoan(currentStateInputs);
            const mortgageRateVal = Number(currentStateInputs.mortgageRate) || 0;
            const propertyTaxVal = Number(currentStateInputs.propertyTax) || 0;
            const homeInsuranceVal = Number(currentStateInputs.homeInsurance) || 0;
            const localTaxRateVal = Number(currentStateInputs.localTaxRate) / 100 || 0;
            const monthlyRentVal = Number(currentStateInputs.monthlyRent) || 0;
            const monthlyMaintenanceVal = Number(currentStateInputs.maintenanceMonthly) || 0;

            // --- BUY SCENARIO ---
            const stateAgi = state === 'California' ? agi + hsaDed : agi;
            const stateMortgageDebtLimit = state === 'California' ? CA_MORTGAGE_DEBT_LIMIT : FEDERAL_MORTGAGE_DEBT_LIMIT;
            const stateDeductibleMortgagePrincipal = Math.min(mortgageAmountVal, stateMortgageDebtLimit);
            const stateAnnualMortgageInterest = getInterestSchedule({
                amount: stateDeductibleMortgagePrincipal,
                annualRate: mortgageRateVal,
                years: 1
            })[0]?.interest || 0;

            const federalDeductibleMortgagePrincipal = Math.min(mortgageAmountVal, FEDERAL_MORTGAGE_DEBT_LIMIT);
            const federalAnnualMortgageInterest = getInterestSchedule({
                amount: federalDeductibleMortgagePrincipal,
                annualRate: mortgageRateVal,
                years: 1
            })[0]?.interest || 0;

            const stateItemizedDed = state === 'Colorado'
                ? federalAnnualMortgageInterest + Math.min(propertyTaxVal, effectiveSaltCap) + otherItemizedVal
                : stateAnnualMortgageInterest + propertyTaxVal + otherItemizedVal;
            const stateStandardDed = STATE_STANDARD_DEDUCTIONS_MFJ[state] || 0;
            const stateDeductionToUse = Math.max(stateItemizedDed, stateStandardDed);
            const stateTaxableIncome = Math.max(0, stateAgi - stateDeductionToUse);

            const stateTax = calculateTax(stateTaxableIncome, STATE_TAX_DATA[state] || []);
            const sdiTax = state === 'California' ? grossIncome * CA_SDI_RATE : 0;
            const localTax = localTaxRateVal > 0 ? grossIncome * localTaxRateVal : 0;

            const totalSaltPaid = stateTax + propertyTaxVal + sdiTax + localTax;
            const cappedSalt = Math.min(totalSaltPaid, effectiveSaltCap);
            const totalFederalItemizedDeductions = federalAnnualMortgageInterest + cappedSalt + otherItemizedVal;
            const deductionToUse = Math.max(totalFederalItemizedDeductions, FEDERAL_STANDARD_DEDUCTION_MFJ);

            const federalTaxableIncome = Math.max(0, agi - deductionToUse);
            const ordinaryIncome = Math.max(0, federalTaxableIncome - longTermGains);
            const ordinaryTax = calculateTax(ordinaryIncome, FEDERAL_BRACKETS_MFJ);

            let capitalGainsTax = 0;
            let remainingLTCG = longTermGains;
            const zeroRateMax = LTCG_BRACKETS_MFJ[0].max;
            const taxableAtZero = Math.min(remainingLTCG, Math.max(0, zeroRateMax - ordinaryIncome));
            remainingLTCG -= taxableAtZero;
            const fifteenRateMax = LTCG_BRACKETS_MFJ[1].max;
            const taxableAtFifteen = Math.min(remainingLTCG, Math.max(0, fifteenRateMax - Math.max(zeroRateMax, ordinaryIncome)));
            capitalGainsTax += taxableAtFifteen * 0.15;
            remainingLTCG -= taxableAtFifteen;
            if (remainingLTCG > 0) {
                capitalGainsTax += remainingLTCG * 0.20;
            }

            const netInvestmentIncome = shortTermGains + longTermGains;
            const niitBase = Math.max(0, Math.min(netInvestmentIncome, agi - NIIT_THRESHOLD_MFJ));
            const niit = niitBase * NIIT_RATE;

            const totalFederalTax = ordinaryTax + capitalGainsTax + niit;
            const totalTaxBurden = totalFederalTax + ficaTax + stateTax + sdiTax + localTax;
            const effectiveTaxRate = totalIncome > 0 ? (totalTaxBurden / totalIncome) * 100 : 0;

            const annualTakeHome = totalIncome - totalTaxBurden - k401Ded - hsaDed - medicalDed;
            const monthlyTakeHome = annualTakeHome / 12;
            const monthlyHousingCost = calculateMonthlyHousingCost(mortgageAmountVal, mortgageRateVal, propertyTaxVal, homeInsuranceVal);
            const monthlyNetCash = monthlyTakeHome - monthlyHousingCost;

            const totalMonthlyExpenses = getStateTotalLivingExpenses(currentCashFlowInputs);
            const monthlyNetSavings = monthlyNetCash - monthlyMaintenanceVal - totalMonthlyExpenses;

            // --- RENT SCENARIO ---
            const rentStateAgi = state === 'California' ? agi + hsaDed : agi;
            const rentStateStandardDed = STATE_STANDARD_DEDUCTIONS_MFJ[state] || 0;
            const rentStateTaxableIncome = Math.max(0, rentStateAgi - rentStateStandardDed);
            const rentStateTax = calculateTax(rentStateTaxableIncome, STATE_TAX_DATA[state] || []);
            const rentSdiTax = state === 'California' ? grossIncome * CA_SDI_RATE : 0;
            const rentLocalTax = localTaxRateVal > 0 ? grossIncome * localTaxRateVal : 0;

            const rentTotalSaltPaid = rentStateTax + rentSdiTax + rentLocalTax;
            const rentCappedSalt = Math.min(rentTotalSaltPaid, effectiveSaltCap);
            const rentItemized = rentCappedSalt + otherItemizedVal;
            const rentDeductionToUse = Math.max(FEDERAL_STANDARD_DEDUCTION_MFJ, rentItemized);

            const rentFederalTaxableIncome = Math.max(0, agi - rentDeductionToUse);
            const rentOrdinaryIncome = Math.max(0, rentFederalTaxableIncome - longTermGains);
            const rentOrdinaryTax = calculateTax(rentOrdinaryIncome, FEDERAL_BRACKETS_MFJ);

            let rentCapitalGainsTax = 0;
            let rentRemainingLTCG = longTermGains;
            const rentTaxableAtZero = Math.min(rentRemainingLTCG, Math.max(0, zeroRateMax - rentOrdinaryIncome));
            rentRemainingLTCG -= rentTaxableAtZero;
            const rentTaxableAtFifteen = Math.min(rentRemainingLTCG, Math.max(0, fifteenRateMax - Math.max(zeroRateMax, rentOrdinaryIncome)));
            rentCapitalGainsTax += rentTaxableAtFifteen * 0.15;
            rentRemainingLTCG -= rentTaxableAtFifteen;
            if (rentRemainingLTCG > 0) {
                rentCapitalGainsTax += rentRemainingLTCG * 0.20;
            }

            const rentNiitBase = Math.max(0, Math.min(netInvestmentIncome, agi - NIIT_THRESHOLD_MFJ));
            const rentNiit = rentNiitBase * NIIT_RATE;

            const rentTotalFederalTax = rentOrdinaryTax + rentCapitalGainsTax + rentNiit;
            const rentTotalTaxBurden = rentTotalFederalTax + ficaTax + rentStateTax + rentSdiTax + rentLocalTax;
            const rentEffectiveTaxRate = totalIncome > 0 ? (rentTotalTaxBurden / totalIncome) * 100 : 0;
            const rentAnnualTakeHome = totalIncome - rentTotalTaxBurden - k401Ded - hsaDed - medicalDed;
            const rentMonthlyTakeHome = rentAnnualTakeHome / 12;
            const rentMonthlyHousingCost = monthlyRentVal;
            const rentMonthlyNetCash = rentMonthlyTakeHome - rentMonthlyHousingCost;
            const rentMonthlyNetSavings = rentMonthlyNetCash - totalMonthlyExpenses;

            newResults[state] = {
                totalTaxBurden, effectiveTaxRate, annualTakeHome, monthlyTakeHome,
                totalFederalTax, ficaTax, ssTax, stateTax, sdiTax, localTax, niit, agi,
                deductionToUse, federalTaxableIncome, stateTaxableIncome, totalSaltPaid,
                monthlyHousingCost, monthlyMaintenance: monthlyMaintenanceVal, monthlyNetCash,
                totalMonthlyExpenses, monthlyNetSavings, effectiveSaltCap,
                itemized: {
                    mortgageInterest: federalAnnualMortgageInterest,
                    salt: cappedSalt,
                    other: otherItemizedVal,
                    stateIncomeTax: stateTax,
                    propertyTax: propertyTaxVal,
                },
                stateStandardDed,
                rent: {
                    totalTaxBurden: rentTotalTaxBurden,
                    effectiveTaxRate: rentEffectiveTaxRate,
                    annualTakeHome: rentAnnualTakeHome,
                    monthlyTakeHome: rentMonthlyTakeHome,
                    monthlyHousingCost: rentMonthlyHousingCost,
                    monthlyNetCash: rentMonthlyNetCash,
                    monthlyNetSavings: rentMonthlyNetSavings,
                    deductionToUse: rentDeductionToUse,
                    federalTaxableIncome: rentFederalTaxableIncome,
                    stateTaxableIncome: rentStateTaxableIncome,
                    totalSaltPaid: rentTotalSaltPaid,
                    totalFederalTax: rentTotalFederalTax,
                    stateTax: rentStateTax,
                    sdiTax: rentSdiTax,
                    localTax: rentLocalTax,
                    niit: rentNiit,
                    stateStandardDed: rentStateStandardDed
                }
            };
        });
        return newResults;
    }, [effectiveGrossIncome, earnerWages, stGains, ltGains, hsa, k401, medicalPremiums, otherItemized, dualEarnerFica, selectedStates, stateInputs, cashFlowInputs]);

    const perStateInterestSchedules = useMemo(() => {
        const schedules = {};
        selectedStates.forEach(state => {
            const currentStateInputs = stateInputs[state] || {};
            const { mortgageAmount: mortgageAmountVal } = resolveStatePurchaseAndLoan(currentStateInputs);
            const mortgageRateVal = Number(currentStateInputs.mortgageRate) || 0;
            const propertyTaxVal = Number(currentStateInputs.propertyTax) || 0;
            const agi = resultsByState[state]?.agi || 0;
            const hsaDed = Number(hsa) || 0;
            const stateAgi = state === 'California' ? agi + hsaDed : agi;
            const otherItemizedVal = Number(otherItemized) || 0;
            const cappedSalt = resultsByState[state]?.itemized?.salt || 0;
            const effectiveSaltCap = resultsByState[state]?.effectiveSaltCap || SALT_CAP_BASE;
            const k401Ded = Number(k401) || 0;
            const medicalDed = Number(medicalPremiums) || 0;
            const ficaTax = resultsByState[state]?.ficaTax || 0;
            const stateTax = resultsByState[state]?.stateTax || 0;
            const sdiTax = resultsByState[state]?.sdiTax || 0;
            const localTax = resultsByState[state]?.localTax || 0;
            const shortTermGains = Number(stGains) || 0;
            const longTermGains = Number(ltGains) || 0;
            const totalIncome = effectiveGrossIncome + shortTermGains + longTermGains;
            const origMonthlyTakeHome = resultsByState[state]?.monthlyTakeHome || 0;
            const stateStandardDed = resultsByState[state]?.stateStandardDed || 0;
            const stateTaxBrackets = STATE_TAX_DATA[state] || [];

            const federalDeductibleMortgagePrincipal = Math.min(mortgageAmountVal, FEDERAL_MORTGAGE_DEBT_LIMIT);
            const fedSchedule = getInterestSchedule({
                amount: federalDeductibleMortgagePrincipal,
                annualRate: mortgageRateVal,
                years: 10,
                armResetYear: Number(armResetYear) || 6,
                armResetDelta: Number(armResetDelta) || 0
            });

            const stateMortgageDebtLimit = state === 'California' ? CA_MORTGAGE_DEBT_LIMIT : FEDERAL_MORTGAGE_DEBT_LIMIT;
            const stateDeductibleMortgagePrincipal = Math.min(mortgageAmountVal, stateMortgageDebtLimit);
            const stateSchedule = getInterestSchedule({
                amount: stateDeductibleMortgagePrincipal,
                annualRate: mortgageRateVal,
                years: 10,
                armResetYear: Number(armResetYear) || 6,
                armResetDelta: Number(armResetDelta) || 0
            });

            const origStateItemized = state === 'Colorado'
                ? (fedSchedule[0]?.interest || 0) + Math.min(propertyTaxVal, effectiveSaltCap) + otherItemizedVal
                : (stateSchedule[0]?.interest || 0) + propertyTaxVal + otherItemizedVal;
            const origStateDed = Math.max(origStateItemized, stateStandardDed);

            const yearRows = [];
            for (let y = 2; y <= 10; ++y) {
                const thisYearFedInterest = fedSchedule[y - 1]?.interest || 0;
                const thisYearStateInterest = stateSchedule[y - 1]?.interest || 0;

                const newFedItemized = thisYearFedInterest + cappedSalt + otherItemizedVal;
                const deductionUsed = Math.max(newFedItemized, FEDERAL_STANDARD_DEDUCTION_MFJ);

                const newMonthlyTakeHome = calcMonthlyTakeHomeDelta({
                    newDeduction: deductionUsed,
                    agi,
                    totalIncome,
                    shortTermGains,
                    longTermGains,
                    k401Ded,
                    hsaDed,
                    medicalDed,
                    ficaTax,
                    stateTax,
                    sdiTax,
                    localTax,
                });

                const newStateItemized = state === 'Colorado'
                    ? thisYearFedInterest + Math.min(propertyTaxVal, effectiveSaltCap) + otherItemizedVal
                    : thisYearStateInterest + propertyTaxVal + otherItemizedVal;
                const stateDedUsed = Math.max(newStateItemized, stateStandardDed);

                const stateTaxDelta = calcStateMonthlyTakeHomeDelta({
                    origDeduction: origStateDed,
                    newDeduction: stateDedUsed,
                    stateAgi,
                    stateTaxBrackets,
                    localTax,
                    sdiTax,
                });

                const dollarImpact = newMonthlyTakeHome - origMonthlyTakeHome + stateTaxDelta;
                yearRows.push({
                    year: y,
                    interest: thisYearFedInterest,
                    impact: dollarImpact
                });
            }
            schedules[state] = yearRows;
        });
        return schedules;
    }, [selectedStates, stateInputs, resultsByState, otherItemized, k401, hsa, medicalPremiums, effectiveGrossIncome, stGains, ltGains, armResetYear, armResetDelta]);

    const toggleRow = (key) => {
        setExpandedRows(prev => ({ ...prev, [key]: !prev[key] }));
    };

    const getDisplayedMetricValue = useCallback((state, key) => {
        const res = resultsByState[state];
        if (!res) return 0;
        if (globalMode === 'rent') {
            if (key === 'annualTakeHome') return res.rent?.annualTakeHome;
            if (key === 'monthlyTakeHome') return res.rent?.monthlyTakeHome;
            if (key === 'monthlyHousingCost') return res.rent?.monthlyHousingCost;
            if (key === 'monthlyNetCash') return res.rent?.monthlyNetCash;
            if (key === 'monthlyNetSavings') return res.rent?.monthlyNetSavings;
            if (key === 'totalTaxBurden') return res.rent?.totalTaxBurden;
            if (key === 'federalTaxableIncome') return res.rent?.federalTaxableIncome;
            if (key === 'stateTaxableIncome') return res.rent?.stateTaxableIncome;
            if (key === 'deductionToUse') return res.rent?.deductionToUse;
            if (key === 'totalSaltPaid') return res.rent?.totalSaltPaid;
        }
        return res[key];
    }, [resultsByState, globalMode]);

    const metrics = [
        { key: 'annualTakeHome', label: 'Annual Take-Home' },
        { key: 'monthlyTakeHome', label: 'Avg. Monthly Take-Home' },
        { key: 'monthlyHousingCost', label: globalMode === 'rent' ? 'Est. Monthly Rent' : 'Est. Monthly Housing (PITI)' },
        { key: 'monthlyNetCash', label: 'Monthly Net After Housing' },
        { key: 'monthlyNetSavings', label: 'Final Monthly Net Savings' },
        { key: 'totalTaxBurden', label: 'Total Tax Burden', expandable: true },
        { key: 'agi', label: 'Adjusted Gross Income' },
        { key: 'federalTaxableIncome', label: 'Federal Taxable Income' },
        { key: 'stateTaxableIncome', label: 'State Taxable Income' },
        { key: 'deductionToUse', label: 'Total Fed Deduction', expandable: true },
        { key: 'totalSaltPaid', label: 'Total SALT Paid (Uncapped)' },
    ];

    const preTaxAnnualSavings = (Number(k401) || 0) + (Number(hsa) || 0);

    return (
        <div className="bg-gray-50 min-h-screen font-sans p-2 sm:p-6 lg:p-8">
            <div className="max-w-screen-2xl mx-auto">
                <header className="mb-6 text-center">
                    <h1 className="text-3xl sm:text-4xl font-bold text-gray-800">2027 Tax & Financial Independence Comparator</h1>
                    <p className="text-sm text-gray-500 mt-1">Married Filing Jointly • IRS Rev. Proc. 2026-35, Per-Earner FICA Cap &amp; Apples-to-Apples Break-Even</p>
                </header>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    {/* Left Input Pane */}
                    <div className="lg:col-span-4 xl:col-span-3 bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
                        <div className="space-y-5">
                            {/* Scenario Management + JSON Backup */}
                            <div className="p-4 border border-indigo-200 bg-indigo-50 rounded-lg">
                                <h3 className="text-xl font-semibold text-indigo-800 mb-3">Scenario Management</h3>
                                <div className="space-y-3">
                                    <InputField label="New Scenario Name" type="text" value={scenarioName} onChange={setScenarioName} placeholder="e.g., SD Coastal Rent vs Buy" />
                                    <button onClick={handleSaveScenario} className="w-full bg-indigo-600 text-white font-bold py-2 px-4 rounded-md hover:bg-indigo-700 transition">Save New Scenario</button>
                                    <button
                                        onClick={handleUpdateScenario}
                                        disabled={!selectedScenario}
                                        className="w-full bg-yellow-500 text-white font-bold py-2 px-4 rounded-md hover:bg-yellow-600 disabled:bg-yellow-200 transition"
                                    >
                                        {selectedScenario ? `Update "${selectedScenario}"` : 'Update Selected Scenario'}
                                    </button>
                                    <div className="flex items-center space-x-2">
                                        <select value={selectedScenario} onChange={(e) => handleLoadScenario(e.target.value)} className="w-full p-2 border border-gray-300 rounded-md bg-white text-sm">
                                            <option value="" disabled>Load a Scenario...</option>
                                            {Object.keys(savedScenarios).map(name => <option key={name} value={name}>{name}</option>)}
                                        </select>
                                        <button onClick={handleDeleteScenario} disabled={!selectedScenario} className="p-2 bg-red-500 text-white rounded-md hover:bg-red-600 disabled:bg-red-300 transition" title="Delete Scenario">
                                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z" /><path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z" /></svg>
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 pt-1">
                                        <button onClick={handleExportJson} className="bg-white text-indigo-700 border border-indigo-300 font-semibold py-1.5 px-2 rounded-md text-xs hover:bg-indigo-100 transition">
                                            Export JSON
                                        </button>
                                        <button onClick={() => fileInputRef.current?.click()} className="bg-white text-indigo-700 border border-indigo-300 font-semibold py-1.5 px-2 rounded-md text-xs hover:bg-indigo-100 transition">
                                            Import JSON
                                        </button>
                                        <input ref={fileInputRef} type="file" accept=".json" onChange={handleImportJson} className="hidden" />
                                    </div>
                                </div>
                            </div>

                            {/* Quick Sub-Market Preset Loader */}
                            <div className="p-3 border border-emerald-200 bg-emerald-50 rounded-lg">
                                <label className="block text-xs font-bold text-emerald-900 uppercase mb-1">Load Sub-Market Housing Preset</label>
                                <select
                                    value={selectedPreset}
                                    onChange={(e) => handleApplySubMarketPreset(e.target.value)}
                                    className="w-full p-2 border border-emerald-300 rounded-md bg-white text-xs font-medium text-gray-800"
                                >
                                    <option value="">Select a city / neighborhood preset...</option>
                                    {Object.keys(SUB_MARKET_PRESETS).map(k => (
                                        <option key={k} value={k}>{k}</option>
                                    ))}
                                </select>
                            </div>

                            <h2 className="text-2xl font-semibold text-gray-800 border-b pb-3 pt-2">Your Financial Inputs</h2>
                            <InputField label="Earner 1 Annual W-2 ($192.3k SS Cap)" value={income} onChange={setIncome} placeholder="e.g., 300000" />
                            <label className="flex items-center space-x-2 px-2 py-1 rounded-md hover:bg-gray-100 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={dualEarnerFica}
                                    onChange={() => setDualEarnerFica(prev => !prev)}
                                    className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="text-xs font-medium text-gray-700">Include Earner 2 W-2 (Separate $192.3k SS Cap)</span>
                            </label>
                            {dualEarnerFica && (
                                <InputField label="Earner 2 Annual W-2 ($192.3k SS Cap)" value={spouseIncome} onChange={setSpouseIncome} placeholder="e.g., 60000" />
                            )}
                            <p className="text-xs text-gray-500 px-1">
                                Combined W-2 Wages: <b>{formatCurrency((Number(income) || 0) + (dualEarnerFica ? (Number(spouseIncome) || 0) : 0))}</b>
                            </p>
                            <InputField label="Short-Term Capital Gains" value={stGains} onChange={setStGains} placeholder="e.g., 5000" />
                            <InputField label="Long-Term Capital Gains" value={ltGains} onChange={setLtGains} placeholder="e.g., 10000" />

                            <h3 className="text-xl font-semibold text-gray-700 pt-4 border-t mt-4">Pre-Tax &amp; Itemized</h3>
                            <InputField label="401(k) Contributions (2027 Max: $51k)" value={k401} onChange={setK401} placeholder="e.g., 51000" />
                            <InputField label="HSA Contributions (2027 Family: $9k)" value={hsa} onChange={setHsa} placeholder="e.g., 9000" />
                            <InputField label="Annual Medical Premiums" value={medicalPremiums} onChange={setMedicalPremiums} placeholder="e.g., 6000" />
                            <InputField label="Other Itemized (Charity, etc.)" value={otherItemized} onChange={setOtherItemized} placeholder="e.g., 5000" />

                            {/* Career & 5/5 ARM Resilience Stress-Testing */}
                            <div className="p-3 border border-amber-200 bg-amber-50 rounded-lg space-y-3">
                                <h3 className="text-sm font-bold text-amber-900 uppercase">Resilience Stress Tests</h3>
                                <InputField
                                    label="W-2 Income Haircut % (AI / Job Shock)"
                                    value={incomeStressHaircut}
                                    onChange={setIncomeStressHaircut}
                                    isRate={true}
                                />
                                {Number(incomeStressHaircut) > 0 && (
                                    <p className="text-xs text-amber-900 font-medium">
                                        Effective W-2 Tested: <b>{formatCurrency(effectiveGrossIncome)}</b>
                                    </p>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    <InputField label="ARM Reset Yr" value={armResetYear} onChange={setArmResetYear} />
                                    <InputField label="Rate Delta %" value={armResetDelta} onChange={setArmResetDelta} isRate={true} />
                                </div>
                            </div>

                            <div className="w-full pt-4 border-t mt-4">
                                <label className="block text-sm font-medium text-gray-700 mb-2">Compare States of Residence</label>
                                <div className="grid grid-cols-2 gap-2">
                                    {Object.keys(STATE_TAX_DATA).map(s => <StateCheckbox key={s} state={s} isSelected={selectedStates.includes(s)} onChange={handleStateSelection} />)}
                                </div>
                                <div className="mt-4">
                                    <label className="flex items-center space-x-2 p-2 rounded-md hover:bg-gray-100 cursor-pointer">
                                        <input type="checkbox" checked={showRentScenario} onChange={() => setShowRentScenario(prev => !prev)} className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
                                        <span className="text-sm font-medium text-gray-800">Show Rent Comparison Table</span>
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Main Section */}
                    <div className="lg:col-span-8 xl:col-span-9 space-y-8">
                        {/* Persistent Mode Bar directly above the Tab Bar */}
                        <div className="bg-white px-4 py-2.5 rounded-xl shadow-sm border border-gray-200 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-gray-600">Active View Mode:</span>
                                <div className="inline-flex rounded-md shadow-sm">
                                    <button
                                        onClick={() => setGlobalMode('buy')}
                                        className={`px-3 py-1 text-xs font-semibold rounded-l-md border transition ${globalMode === 'buy' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-gray-50 text-gray-700 border-gray-300 hover:bg-gray-100'}`}
                                    >
                                        Buy Scenario
                                    </button>
                                    <button
                                        onClick={() => setGlobalMode('rent')}
                                        className={`px-3 py-1 text-xs font-semibold rounded-r-md border transition ${globalMode === 'rent' ? 'bg-blue-600 text-white border-blue-600' : 'bg-gray-50 text-gray-700 border-gray-300 hover:bg-gray-100'}`}
                                    >
                                        Rent Scenario (Keeps Buy Inputs)
                                    </button>
                                </div>
                            </div>
                            <span className="text-xs text-gray-500">
                                {globalMode === 'buy'
                                    ? 'Editing Purchase Price or Down Payment dynamically updates Loan Amount & PITI.'
                                    : 'Rent mode active — Buy mortgage, tax & down payment fields remain intact.'}
                            </span>
                        </div>

                        <div className="border-b border-gray-200">
                            <nav className="-mb-px flex space-x-2 sm:space-x-6">
                                <TabButton label="State Comparison" isActive={activeView === 'comparison'} onClick={() => setActiveView('comparison')} />
                                <TabButton label="Cash Flow" isActive={activeView === 'cashflow'} onClick={() => setActiveView('cashflow')} />
                                <TabButton label="Retirement & FI" isActive={activeView === 'retirement'} onClick={() => setActiveView('retirement')} />
                                <TabButton label="Break-Even Analysis" isActive={activeView === 'breakeven'} onClick={() => setActiveView('breakeven')} />
                            </nav>
                        </div>

                        {activeView === 'comparison' && (
                            <>
                                <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 mb-6">
                                        <h2 className="text-xl sm:text-2xl font-semibold text-gray-800">
                                            State Comparison Summary ({globalMode === 'rent' ? 'Active: Rent Scenario' : 'Active: Buy Scenario'})
                                        </h2>
                                        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${globalMode === 'rent' ? 'bg-blue-100 text-blue-800' : 'bg-indigo-100 text-indigo-800'}`}>
                                            {globalMode === 'rent' ? 'Rent Mode — Buy Inputs Preserved' : 'Buy Mode — PITI & Mortgage Math'}
                                        </span>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="min-w-full divide-y divide-gray-200">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Metric</th>
                                                    {selectedStates.map(state => <th key={state} className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">{state}</th>)}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {metrics.map((metric) => (
                                                    <React.Fragment key={metric.key}>
                                                        <tr className={expandedRows[metric.key] ? 'bg-indigo-50' : (metrics.indexOf(metric) % 2 === 0 ? 'bg-white' : 'bg-gray-50')}>
                                                            <td className="px-4 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                                                                {metric.expandable && (
                                                                    <button onClick={() => toggleRow(metric.key)} className="mr-2 text-indigo-600">
                                                                        {expandedRows[metric.key] ? '[-]' : '[+]'}
                                                                    </button>
                                                                )}
                                                                {metric.label}
                                                            </td>
                                                            {selectedStates.map(state => (
                                                                <td key={state} className="px-4 py-4 whitespace-nowrap text-sm text-gray-700 text-right font-mono">
                                                                    {formatCurrency(getDisplayedMetricValue(state, metric.key))}
                                                                </td>
                                                            ))}
                                                        </tr>
                                                        {metric.expandable && expandedRows[metric.key] && (
                                                            <>
                                                                {metric.key === 'totalTaxBurden' && (
                                                                    <>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600">Federal Tax</td>{selectedStates.map(s => {
                                                                            const val = globalMode === 'rent'
                                                                                ? (resultsByState[s]?.rent?.totalFederalTax - resultsByState[s]?.rent?.niit)
                                                                                : (resultsByState[s]?.totalFederalTax - resultsByState[s]?.niit);
                                                                            return <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(val)}</td>;
                                                                        })}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600">NIIT (3.8%)</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.niit : resultsByState[s]?.niit)}</td>)}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600">FICA (Per-Earner SS + Medicare)</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(resultsByState[s]?.ficaTax)}</td>)}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600">State Income Tax</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.stateTax : resultsByState[s]?.stateTax)}</td>)}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600">Local Income Tax</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.localTax : resultsByState[s]?.localTax)}</td>)}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600">CA SDI Tax (1.4%)</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.sdiTax : resultsByState[s]?.sdiTax)}</td>)}</tr>
                                                                    </>
                                                                )}
                                                                {metric.key === 'deductionToUse' && (
                                                                    <>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600 font-semibold">Fed Standard ($33,200) vs. Itemized</td>{selectedStates.map(s => {
                                                                            const itemizedSum = globalMode === 'rent'
                                                                                ? (resultsByState[s]?.rent?.deductionToUse || FEDERAL_STANDARD_DEDUCTION_MFJ)
                                                                                : (resultsByState[s]?.itemized.mortgageInterest + resultsByState[s]?.itemized.salt + resultsByState[s]?.itemized.other);
                                                                            return <td key={s} className="px-4 py-2 text-right font-mono text-sm font-semibold">{formatCurrency(itemizedSum)}</td>;
                                                                        })}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-16 pr-4 py-2 text-sm text-gray-500">Mortgage Interest</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(globalMode === 'rent' ? 0 : resultsByState[s]?.itemized.mortgageInterest)}</td>)}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-16 pr-4 py-2 text-sm text-gray-500">
                                                                            <button onClick={() => toggleRow('saltDetail')} className="mr-2 text-indigo-600 text-xs">{expandedRows['saltDetail'] ? '[-]' : '[+]'}</button>
                                                                            SALT (Capped at {formatCurrency(resultsByState[selectedStates[0]]?.effectiveSaltCap || SALT_CAP_BASE)})
                                                                        </td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(globalMode === 'rent' ? Math.min(resultsByState[s]?.rent?.totalSaltPaid || 0, resultsByState[s]?.effectiveSaltCap || SALT_CAP_BASE) : resultsByState[s]?.itemized.salt)}</td>)}</tr>
                                                                        {expandedRows['saltDetail'] && (
                                                                            <>
                                                                                <tr className="bg-gray-200"><td className="pl-20 pr-4 py-1 text-xs text-gray-500">State Income Tax</td>{selectedStates.map(s => <td key={s} className="px-4 py-1 text-right font-mono text-xs">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.stateTax : resultsByState[s]?.itemized.stateIncomeTax)}</td>)}</tr>
                                                                                <tr className="bg-gray-200"><td className="pl-20 pr-4 py-1 text-xs text-gray-500">Property Tax</td>{selectedStates.map(s => <td key={s} className="px-4 py-1 text-right font-mono text-xs">{formatCurrency(globalMode === 'rent' ? 0 : resultsByState[s]?.itemized.propertyTax)}</td>)}</tr>
                                                                                <tr className="bg-gray-200"><td className="pl-20 pr-4 py-1 text-xs text-gray-500">Local Tax</td>{selectedStates.map(s => <td key={s} className="px-4 py-1 text-right font-mono text-xs">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.localTax : resultsByState[s]?.localTax)}</td>)}</tr>
                                                                                <tr className="bg-gray-200"><td className="pl-20 pr-4 py-1 text-xs text-gray-500">CA SDI Tax</td>{selectedStates.map(s => <td key={s} className="px-4 py-1 text-right font-mono text-xs">{formatCurrency(globalMode === 'rent' ? resultsByState[s]?.rent?.sdiTax : resultsByState[s]?.sdiTax)}</td>)}</tr>
                                                                            </>
                                                                        )}
                                                                        <tr className="bg-gray-100"><td className="pl-16 pr-4 py-2 text-sm text-gray-500">Other Itemized</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm">{formatCurrency(resultsByState[s]?.itemized.other)}</td>)}</tr>
                                                                        <tr className="bg-gray-100"><td className="pl-12 pr-4 py-2 text-sm text-gray-600 font-semibold">State Standard Deduction</td>{selectedStates.map(s => <td key={s} className="px-4 py-2 text-right font-mono text-sm font-semibold">{formatCurrency(resultsByState[s]?.stateStandardDed)}</td>)}</tr>
                                                                    </>
                                                                )}
                                                            </>
                                                        )}
                                                    </React.Fragment>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    {selectedStates.length === 0 && (<div className="text-center py-10 text-gray-500"><p>Please select one or more states to see a comparison.</p></div>)}
                                </div>

                                {/* --- State-specific Details Panel --- */}
                                <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200">
                                    <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 border-b pb-3 mb-6">State-Specific Housing &amp; Local Inputs</h2>
                                    <div className="flex overflow-x-auto space-x-4 pb-4 -mx-4 sm:-mx-6 px-4 sm:px-6">
                                        {selectedStates.map(state => {
                                            const isExpanded = expandedSchedules[state] || false;
                                            const { purchasePrice, downPayment, mortgageAmount: mortgageAmt } = resolveStatePurchaseAndLoan(stateInputs[state] || {});
                                            const baseRate = Number(stateInputs[state]?.mortgageRate) || 0;
                                            const displaySchedule = getInterestSchedule({
                                                amount: mortgageAmt,
                                                annualRate: baseRate,
                                                years: 10,
                                                armResetYear: Number(armResetYear) || 6,
                                                armResetDelta: Number(armResetDelta) || 0
                                            });
                                            const postResetPITI = Number(armResetDelta) !== 0
                                                ? calculateMonthlyHousingCost(mortgageAmt, Math.max(0.5, baseRate + Number(armResetDelta)), stateInputs[state]?.propertyTax, stateInputs[state]?.homeInsurance)
                                                : null;
                                            return (
                                                <div key={state} className="p-4 border border-gray-200 rounded-lg flex-shrink-0 w-64 sm:w-72 bg-gray-50 shadow-sm">
                                                    <h4 className="text-lg font-semibold text-indigo-700 mb-4 text-center">{state}</h4>
                                                    <div className="space-y-3">
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Home Purchase Price (Buy)</label>
                                                            <div className="relative"><span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span><input type="number" value={purchasePrice} onChange={(e) => handleStateInputChange(state, 'purchasePrice', e.target.value)} className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Down Payment (Updates Loan &amp; PITI)</label>
                                                            <div className="relative"><span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span><input type="number" value={downPayment} onChange={(e) => handleStateInputChange(state, 'downPayment', e.target.value)} className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-indigo-300 rounded-md shadow-sm" /></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Mortgage Loan Amount (Auto-Synced)</label>
                                                            <div className="relative"><span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span><input type="number" value={mortgageAmt} onChange={(e) => handleStateInputChange(state, 'mortgageAmount', e.target.value)} className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Mortgage Interest Rate (Buy)</label>
                                                            <div className="relative"><input type="number" value={stateInputs[state]?.mortgageRate ?? ''} onChange={(e) => handleStateInputChange(state, 'mortgageRate', e.target.value)} className="w-full px-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /><span className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500 text-sm">%</span></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Annual Property Tax (Buy)</label>
                                                            <div className="relative"><span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span><input type="number" value={stateInputs[state]?.propertyTax ?? ''} onChange={(e) => handleStateInputChange(state, 'propertyTax', e.target.value)} className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Annual Home Insurance (Buy)</label>
                                                            <div className="relative"><span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span><input type="number" value={stateInputs[state]?.homeInsurance ?? ''} onChange={(e) => handleStateInputChange(state, 'homeInsurance', e.target.value)} className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-gray-600 mb-1">Monthly Maintenance Reserve (Buy)</label>
                                                            <div className="relative"><span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span><input type="number" value={stateInputs[state]?.maintenanceMonthly ?? ''} onChange={(e) => handleStateInputChange(state, 'maintenanceMonthly', e.target.value)} placeholder="0" className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /></div>
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-medium text-blue-800 mb-1">Estimated Monthly Rent (Rent)</label>
                                                            <div className="relative">
                                                                <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-500 text-sm">$</span>
                                                                <input type="number" value={stateInputs[state]?.monthlyRent ?? ''} onChange={(e) => handleStateInputChange(state, 'monthlyRent', e.target.value)} className="w-full pl-5 pr-2 py-1 text-sm bg-white border border-blue-300 rounded-md shadow-sm" />
                                                            </div>
                                                        </div>
                                                        {STATES_WITH_LOCAL_TAX.includes(state) && (
                                                            <div>
                                                                <label className="block text-xs font-medium text-gray-600 mb-1">Est. Local Income Tax Rate</label>
                                                                <div className="relative"><input type="number" value={stateInputs[state]?.localTaxRate ?? ''} onChange={(e) => handleStateInputChange(state, 'localTaxRate', e.target.value)} className="w-full px-2 py-1 text-sm bg-white border border-gray-300 rounded-md shadow-sm" /><span className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500 text-sm">%</span></div>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="mt-4 pt-4 border-t border-gray-200">
                                                        <p className="text-sm font-medium text-gray-600">Est. Monthly Housing Cost (Buy PITI)</p>
                                                        <p className="text-xl sm:text-2xl font-bold text-gray-800">
                                                            {formatCurrency(calculateMonthlyHousingCost(
                                                                mortgageAmt,
                                                                stateInputs[state]?.mortgageRate,
                                                                stateInputs[state]?.propertyTax,
                                                                stateInputs[state]?.homeInsurance
                                                            ))}
                                                        </p>
                                                        {postResetPITI !== null && (
                                                            <p className="text-xs font-semibold text-amber-800 mt-1">
                                                                Yr {armResetYear}+ Reset PITI: ~{formatCurrency(postResetPITI)}/mo
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div className="mt-4 border-t pt-4">
                                                        <button
                                                            className="flex items-center text-xs font-semibold text-indigo-700 mb-2 hover:underline"
                                                            onClick={() =>
                                                                setExpandedSchedules(prev => ({ ...prev, [state]: !isExpanded }))
                                                            }
                                                        >
                                                            {isExpanded ? '[-]' : '[+]'} First 10 Years: Deduction &amp; ARM Impact
                                                        </button>
                                                        {isExpanded && (
                                                            <>
                                                                <table className="min-w-full text-xs border">
                                                                    <thead>
                                                                        <tr>
                                                                            <th className="px-2 py-1 border-b text-left">Year</th>
                                                                            <th className="px-2 py-1 border-b text-right">Interest</th>
                                                                            <th className="px-2 py-1 border-b text-right">$ Impact</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {displaySchedule.slice(1, 10).map((row, idx) => {
                                                                            const impact = perStateInterestSchedules[state]?.[idx]?.impact;
                                                                            return (
                                                                                <tr key={row.year}>
                                                                                    <td className="px-2 py-1">{row.year}</td>
                                                                                    <td className="px-2 py-1 text-right">{formatCurrency(row.interest)}</td>
                                                                                    <td className={`px-2 py-1 text-right ${impact < 0 ? 'text-red-700' : impact > 0 ? 'text-green-700' : ''}`}>
                                                                                        {impact === 0 || impact == null ? '-' : formatCurrency(impact)}
                                                                                    </td>
                                                                                </tr>
                                                                            );
                                                                        })}
                                                                    </tbody>
                                                                </table>
                                                                <p className="mt-1 text-xxs text-gray-500">
                                                                    "$ Impact" is the change in avg. monthly take-home pay vs. Year 1.
                                                                </p>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {selectedStates.length > 0 && <AnalysisCharts resultsByState={resultsByState} selectedStates={selectedStates} globalMode={globalMode} />}
                                {selectedStates.length > 0 && showRentScenario && (
                                    <div className="bg-white p-4 sm:p-6 rounded-xl shadow-lg border border-gray-200 mt-8">
                                        <h2 className="text-xl sm:text-2xl font-semibold text-gray-800 border-b pb-3 mb-6">
                                            Rent vs. Buy: Net True Monthly Cost After Tax Savings &amp; Maintenance
                                        </h2>
                                        <div className="overflow-x-auto">
                                            <table className="min-w-full divide-y divide-gray-200">
                                                <thead className="bg-gray-50">
                                                    <tr>
                                                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">State</th>
                                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Monthly PITI</th>
                                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Maint. Reserve</th>
                                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Tax Savings</th>
                                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Net Buy Cost</th>
                                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Rent</th>
                                                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Delta</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {selectedStates.map((state) => {
                                                        const piti = resultsByState[state]?.monthlyHousingCost ?? 0;
                                                        const maint = resultsByState[state]?.monthlyMaintenance ?? 0;
                                                        const taxSavings =
                                                            (resultsByState[state]?.monthlyTakeHome ?? 0) -
                                                            (resultsByState[state]?.rent?.monthlyTakeHome ?? 0);
                                                        const netMortgageCost = piti + maint - taxSavings;
                                                        const rent = resultsByState[state]?.rent?.monthlyHousingCost ?? Number(stateInputs[state]?.monthlyRent ?? 0);
                                                        const cashDelta = netMortgageCost - rent;
                                                        return (
                                                            <tr key={state} className={cashDelta > 0 ? 'bg-red-50' : cashDelta < 0 ? 'bg-green-50' : ''}>
                                                                <td className="px-4 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{state}</td>
                                                                <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-700 text-right font-mono">{formatCurrency(piti)}</td>
                                                                <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-700 text-right font-mono">{formatCurrency(maint)}</td>
                                                                <td className="px-4 py-4 whitespace-nowrap text-sm text-green-700 text-right font-mono">-{formatCurrency(taxSavings)}</td>
                                                                <td className="px-4 py-4 whitespace-nowrap text-sm font-semibold text-gray-900 text-right font-mono">{formatCurrency(netMortgageCost)}</td>
                                                                <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-700 text-right font-mono">{formatCurrency(rent)}</td>
                                                                <td className={`px-4 py-4 whitespace-nowrap text-sm font-bold text-right font-mono ${cashDelta > 0 ? 'text-red-700' : cashDelta < 0 ? 'text-green-700' : ''}`}>
                                                                    {formatCurrency(cashDelta)}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                        <p className="mt-3 text-xs text-gray-500">
                                            <b>Cash Delta</b> = (Monthly PITI + Maintenance Reserve − Tax Savings) minus Rent. Positive means buying requires more monthly cash outflow than renting.
                                        </p>
                                    </div>
                                )}
                            </>
                        )}

                        {activeView === 'cashflow' && (
                            <CashFlowAnalysis
                                selectedStates={selectedStates}
                                resultsByState={resultsByState}
                                cashFlowInputs={cashFlowInputs}
                                handleCashFlowInputChange={handleCashFlowInputChange}
                                selectedScenario={selectedScenario}
                                onUpdateScenario={handleUpdateScenario}
                                globalMode={globalMode}
                            />
                        )}

                        {activeView === 'retirement' && (
                            <RetirementAnalysis
                                resultsByState={resultsByState}
                                selectedStates={selectedStates}
                                stateInputs={stateInputs}
                                closingCostsBuying={breakEvenInputs.closingCostsBuying}
                                retirementInputs={retirementInputs}
                                handleRetirementInputChange={handleRetirementInputChange}
                                preTaxAnnualSavings={preTaxAnnualSavings}
                                globalMode={globalMode}
                                onSetGlobalMode={setGlobalMode}
                            />
                        )}

                        {activeView === 'breakeven' && (
                            <BreakEvenAnalysis
                                resultsByState={resultsByState}
                                selectedStates={selectedStates}
                                stateInputs={stateInputs}
                                breakEvenInputs={breakEvenInputs}
                                handleBreakEvenInputChange={handleBreakEvenInputChange}
                                armResetYear={armResetYear}
                                armResetDelta={armResetDelta}
                            />
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
