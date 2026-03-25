const ALLOWED_PRICE_HISTORY_SOURCES = new Set([
    'pamphlet',
    'scraping',
    'web_scraping',
]);
/**
 * Keep price history writes compatible with the database constraint.
 */
export function normalizePriceHistorySource(source) {
    const value = String(source || '').trim().toLowerCase();
    if (ALLOWED_PRICE_HISTORY_SOURCES.has(value)) {
        return value;
    }
    if (value.startsWith('expired_deal:')) {
        return 'scraping';
    }
    if (value.includes('pamphlet') || value.includes('catalogue')) {
        return 'pamphlet';
    }
    return 'scraping';
}
//# sourceMappingURL=price-history-source.js.map