import 'dotenv/config';
import { IntermartScraper } from '../intermarkt/intermarkt-scraper';
import { SuperUScraper } from '../super-u/super-u-scraper';
import { WinnersScraper } from '../winners/winners-scraper';
function requireSupermarketId(envKey) {
    const raw = process.env[envKey];
    if (!raw) {
        throw new Error(`Missing ${envKey} in environment variables (.env)`);
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
        throw new Error(`Invalid ${envKey} value: ${raw}`);
    }
    return parsed;
}
function buildDateRange(daysAhead = 7) {
    const now = new Date();
    const end = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
    const startDate = now.toISOString().split('T')[0];
    const endDate = end.toISOString().split('T')[0];
    return { startDate, endDate, startDateObj: now, endDateObj: end };
}
export async function runSuperUScrape() {
    const supermarketId = requireSupermarketId('SUPERU_SUPERMARKET_ID');
    const { startDate, endDate } = buildDateRange();
    const scraper = new SuperUScraper();
    const result = await scraper.scrapeAndSave(supermarketId, startDate, endDate);
    return {
        retailer: 'Super U',
        productsCreated: result.productsCreated,
        dealsCreated: result.dealsCreated,
        errors: result.errors,
    };
}
export async function runWinnersScrape() {
    const supermarketId = requireSupermarketId('WINNERS_SUPERMARKET_ID');
    const { startDate, endDate } = buildDateRange();
    const scraper = new WinnersScraper();
    const result = await scraper.scrapeAndSave(supermarketId, startDate, endDate);
    return {
        retailer: 'Winners',
        productsCreated: result.productsCreated,
        dealsCreated: result.dealsCreated,
        errors: result.errors,
        extra: { brochuresSaved: result.brochuresSaved },
    };
}
export async function runIntermartScrape() {
    const supermarketId = requireSupermarketId('INTERMART_SUPERMARKET_ID');
    const { startDate, endDate } = buildDateRange();
    const scraper = new IntermartScraper();
    const result = await scraper.scrapeAndSave(supermarketId, startDate, endDate);
    return {
        retailer: 'Intermart',
        productsCreated: result.productsCreated,
        dealsCreated: result.dealsCreated,
        errors: [],
    };
}
//# sourceMappingURL=run-helpers.js.map