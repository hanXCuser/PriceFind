const DEFAULT_MAX_PRICE = 10000;
const DEFAULT_MIN_PRICE = 1;
export function parseProductsFromOcrText(text, options = {}) {
    const maxPrice = options.maxPrice ?? DEFAULT_MAX_PRICE;
    const minPrice = options.minPrice ?? DEFAULT_MIN_PRICE;
    const products = [];
    const lines = text
        .split('\n')
        .map((line) => normalizeOcrLine(line))
        .filter((line) => line.length > 5);
    const priceRegex = /(.+?)\s+(?:Rs\.?|R\$|MUR)?\s*(\d{1,5}(?:[\.,]\d{2})?)/i;
    const allPriceRegex = /(\d{1,5}(?:[\.,]\d{2})?)/g;
    const discountRegex = /(-?\d{1,2})\s*%/;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!isLikelyProductLine(line))
            continue;
        if (line.match(/catalogue|retailers|home|valid|february|march|january/i)) {
            continue;
        }
        const match = line.match(priceRegex);
        if (match) {
            const name = cleanProductName(match[1]);
            const rawPrices = (line.match(allPriceRegex) || [])
                .map((value) => parseFloat(value.replace(',', '.')))
                .filter((value) => Number.isFinite(value) && value > 0);
            const prices = filterUnitNumbers(line, rawPrices);
            if (prices.length === 0)
                continue;
            const salePrice = Math.max(...prices);
            let originalPrice = prices.length > 1 ? Math.min(...prices) : undefined;
            let discountMatch = line.match(discountRegex);
            let discount = discountMatch ? Math.abs(parseInt(discountMatch[1], 10)) : undefined;
            const hasCurrencyMarker = /\b(Rs\.?|R\$|MUR)\b/i.test(line);
            const nextLine = lines[i + 1] || '';
            const nextLineRawPrices = (nextLine.match(allPriceRegex) || [])
                .map((value) => parseFloat(value.replace(',', '.')))
                .filter((value) => Number.isFinite(value) && value > 0);
            if (!originalPrice && nextLine) {
                const filteredNextPrices = filterUnitNumbers(nextLine, nextLineRawPrices);
                const candidate = filteredNextPrices.find((value) => value > salePrice);
                if (candidate) {
                    originalPrice = candidate;
                }
            }
            if (!discount && nextLine) {
                discountMatch = nextLine.match(discountRegex);
                if (discountMatch) {
                    discount = Math.abs(parseInt(discountMatch[1], 10));
                }
            }
            if (!line.match(discountRegex) && !nextLine.match(discountRegex)) {
                discount = undefined;
            }
            if (salePrice >= minPrice &&
                salePrice < maxPrice &&
                name.length > 3 &&
                isReadableProductName(name)) {
                products.push({
                    name,
                    salePrice,
                    originalPrice,
                    discount,
                    ocrPrices: rawPrices,
                    ocrNextPrices: nextLineRawPrices.length ? nextLineRawPrices : undefined,
                    ocrDiscountPercent: discount,
                    ocrSourceLine: line,
                    ocrNextLine: nextLine || undefined,
                    brand: extractBrand(name),
                    category: 'General',
                    unit: extractUnit(name),
                    description: name,
                });
            }
        }
    }
    return products;
}
export function normalizeOcrLine(line) {
    return line
        .replace(/[|_~^]+/g, ' ')
        .replace(/[^\p{L}\p{N}\s%.,()\-\/]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
export function isLikelyProductLine(line) {
    const letters = line.match(/\p{L}/gu)?.length ?? 0;
    const digits = line.match(/\d/g)?.length ?? 0;
    if (letters < 4 || digits < 1)
        return false;
    const tokens = line.split(' ').filter(Boolean);
    const wordTokens = tokens.filter((token) => /\p{L}/u.test(token));
    const singleLetterTokens = wordTokens.filter((token) => token.length === 1);
    if (wordTokens.length < 2)
        return false;
    if (singleLetterTokens.length / wordTokens.length > 0.4)
        return false;
    const alphaRatio = letters / Math.max(line.length, 1);
    if (alphaRatio < 0.25)
        return false;
    return true;
}
export function cleanProductName(name) {
    const trimmed = name
        .replace(/\s+/g, ' ')
        .replace(/[^\w\s\-\.\(\)]/g, '')
        .trim()
        .substring(0, 150);
    const tokens = trimmed.split(' ').filter(Boolean);
    const cleanedTokens = tokens.filter((token) => {
        if (/^\d+$/.test(token))
            return false;
        if (token.length <= 1)
            return false;
        return true;
    });
    return cleanedTokens.join(' ');
}
export function extractBrand(name) {
    const words = name.split(' ');
    return words.find((word) => /^[A-Z][a-z]+$/.test(word));
}
export function extractUnit(name) {
    const match = name.match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml|pack|piece|unit)/i);
    return match ? `${match[1]}${match[2].toLowerCase()}` : undefined;
}
function filterUnitNumbers(line, prices) {
    if (prices.length === 0)
        return prices;
    const unitRegex = /(\d+(?:[\.,]\d+)?)\s*(kg|g|l|ml|cl|pack|pcs|piece|unit)/ig;
    const unitNumbers = new Set();
    let match = null;
    while ((match = unitRegex.exec(line)) !== null) {
        const value = parseFloat(match[1].replace(',', '.'));
        if (Number.isFinite(value)) {
            unitNumbers.add(value);
        }
    }
    return prices.filter((value) => !unitNumbers.has(value));
}
function isReadableProductName(name) {
    const tokens = name.split(' ').filter(Boolean);
    if (tokens.length < 2)
        return false;
    const alphaCount = (name.match(/[a-zA-Z]/g) || []).length;
    const totalChars = name.replace(/\s/g, '').length;
    if (totalChars > 0 && alphaCount / totalChars < 0.4)
        return false;
    const vowelCount = (name.match(/[aeiouAEIOU]/g) || []).length;
    if (alphaCount > 0 && vowelCount / alphaCount < 0.2)
        return false;
    const shortTokens = tokens.filter((token) => token.length <= 2);
    if (shortTokens.length / tokens.length > 0.5)
        return false;
    return true;
}
//# sourceMappingURL=ocr-heuristics.js.map