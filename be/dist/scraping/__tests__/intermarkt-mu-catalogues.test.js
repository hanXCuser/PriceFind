import { beforeAll, describe, expect, it } from 'vitest';
import { MUCataloguesScraper } from '../mu-catalogues/mu-catalogues-scraper';
const live = process.env.SCRAPER_LIVE_TEST === '1';
const testFn = live ? it : it.skip;
describe('mu-catalogues Intermarkt OCR (no DB)', () => {
    beforeAll(() => {
        process.env.SCRAPER_OCR_MAX_PAGES = process.env.SCRAPER_OCR_MAX_PAGES || '2';
    });
    testFn('scrapes products without saving to database', async () => {
        const scraper = new MUCataloguesScraper();
        const catalogue = await scraper.getLatestCatalogue('intermart');
        expect(catalogue).toBeTruthy();
        if (!catalogue)
            return;
        const products = await scraper.scrapeProducts(catalogue.url);
        expect(products.length).toBeGreaterThan(0);
        const sample = products.slice(0, 5).map((product) => ({
            name: product.name,
            salePrice: product.salePrice,
            originalPrice: product.originalPrice,
            discount: product.discount,
        }));
        console.log('Sample products:', sample);
    }, 120000);
});
//# sourceMappingURL=intermarkt-mu-catalogues.test.js.map