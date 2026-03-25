import * as cheerio from 'cheerio';
import puppeteer from 'puppeteer';
import fetch from 'node-fetch';
import Tesseract from 'tesseract.js';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { createHash } from 'crypto';
import { DatabaseService } from '../database.js';
import { ScraperLogger, ScraperUtils } from '../utils.js';
import { preprocessImageForOcr } from '../brochure-ocr.js';
import { parseProductsFromOcrText } from '../ocr-heuristics.js';
import { extractProductsWithAiVision } from '../ai-vision-ocr.js';
import { supabase } from '../supabase-node.js';
export class MUCataloguesScraper {
    baseUrl = 'https://mu-catalogues.com';
    db;
    utils;
    logger = new ScraperLogger({ scraper: 'mu-catalogues' });
    corePath = this.resolveLstmCorePath();
    productImageBucket = process.env.PRODUCT_IMAGE_BUCKET || 'product-images';
    productImageBucketEnsured = false;
    constructor() {
        this.db = new DatabaseService();
        this.utils = new ScraperUtils({
            baseUrl: this.baseUrl,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            },
        });
    }
    resolveLstmCorePath() {
        const envPath = process.env.TESSERACT_CORE_PATH;
        const defaultPath = path.resolve(process.cwd(), 'node_modules', 'tesseract.js-core', 'tesseract-core-lstm.wasm.js');
        const candidate = envPath || defaultPath;
        if (fs.existsSync(candidate)) {
            return candidate;
        }
        this.logger.warn('LSTM core not found; OCR may fall back');
        return undefined;
    }
    // ======================================================
    // GET LATEST CATALOGUE
    // ======================================================
    async getLatestCatalogue(retailerSlug) {
        this.logger.info(`Finding latest catalogue for ${retailerSlug}...`);
        try {
            const html = await this.utils.fetchPage(`/${retailerSlug}-catalogues`);
            const $ = cheerio.load(html);
            const firstCatalogue = $('a[href*="leaflet-"]').first();
            if (!firstCatalogue.length)
                return null;
            const url = firstCatalogue.attr('href') || '';
            const title = firstCatalogue.text().trim();
            const catalogueUrl = url.startsWith('http') ? url : `${this.baseUrl}${url}`;
            const dateText = firstCatalogue.text();
            const dateMatch = dateText.match(/(\d{1,2}\s+\w+\s+\d{4})\s*-\s*(\d{1,2}\s+\w+\s+\d{4})/);
            let validFrom = null;
            let validTo = null;
            if (dateMatch) {
                validFrom = new Date(dateMatch[1]).toISOString().split('T')[0];
                validTo = new Date(dateMatch[2]).toISOString().split('T')[0];
            }
            else {
                const leafletDates = await this.extractDatesFromLeafletPage(catalogueUrl);
                validFrom = leafletDates?.validFrom || null;
                validTo = leafletDates?.validTo || null;
            }
            return {
                title,
                url: catalogueUrl,
                validFrom,
                validTo,
                retailerName: retailerSlug,
            };
        }
        catch (error) {
            this.logger.error('Failed to fetch latest catalogue', error);
            return null;
        }
    }
    // ======================================================
    // OCR IMAGE EXTRACTION (NEW CORRECT METHOD)
    // ======================================================
    async extractProductsWithOCR(catalogueUrl) {
        this.logger.info(`Starting OCR for: ${catalogueUrl}`);
        const browser = await puppeteer.launch({ headless: true });
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 720 });
        const imageUrls = new Set();
        const brochureRegex = /\d+-600-100000\.jpe?g(?:\?.*)?$/i;
        // Capture brochure images from network
        page.on('response', (response) => {
            const url = response.url();
            if (brochureRegex.test(url)) {
                imageUrls.add(url);
            }
        });
        await page.goto(catalogueUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('img', { timeout: 10000 }).catch(() => { });
        await this.scrollPageForImages(page);
        await new Promise(resolve => setTimeout(resolve, 4000));
        const html = await page.content();
        const domImageUrls = this.extractBrochureImageUrlsFromHtml(html, brochureRegex);
        for (const url of domImageUrls) {
            imageUrls.add(url);
        }
        await new Promise(resolve => setTimeout(resolve, 5000));
        await browser.close();
        this.logger.info(`Found ${imageUrls.size} brochure pages`);
        if (imageUrls.size === 0)
            return [];
        const products = [];
        const imageUrlList = Array.from(imageUrls);
        const maxPagesRaw = process.env.SCRAPER_OCR_MAX_PAGES;
        const maxPages = maxPagesRaw ? Number.parseInt(maxPagesRaw, 10) : NaN;
        const limitedImageUrls = Number.isFinite(maxPages) && maxPages > 0
            ? imageUrlList.slice(0, maxPages)
            : imageUrlList;
        if (limitedImageUrls.length !== imageUrlList.length) {
            this.logger.info(`Limiting OCR pages to ${limitedImageUrls.length}`);
        }
        const ocrProvider = (process.env.SCRAPER_OCR_PROVIDER || 'ai').toLowerCase();
        if (ocrProvider === 'ai') {
            this.logger.info(`Using AI OCR provider for ${limitedImageUrls.length} page(s)...`);
            const aiProducts = await extractProductsWithAiVision('mu-catalogues', limitedImageUrls);
            const fallbackImageUrl = limitedImageUrls[0];
            const productsWithFallback = aiProducts.map((product) => ({
                ...product,
                image_url: product.image_url || fallbackImageUrl,
            }));
            const productsWithCrops = await this.attachCroppedProductImages(productsWithFallback);
            products.push(...productsWithCrops);
        }
        else {
            for (let i = 0; i < limitedImageUrls.length; i++) {
                this.logger.info(`Processing page ${i + 1}/${limitedImageUrls.length}`);
                const response = await fetch(limitedImageUrls[i]);
                const imageBuffer = Buffer.from(await response.arrayBuffer());
                const preprocessedBuffer = await preprocessImageForOcr(imageBuffer, {
                    logger: this.logger.withStep('preprocess'),
                });
                const { data: { text } } = await Tesseract.recognize(preprocessedBuffer, 'eng+fra', {
                    tessedit_pageseg_mode: '6',
                    tessedit_ocr_engine_mode: '1',
                    preserve_interword_spaces: '1',
                    user_defined_dpi: '300',
                    tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%.,/()\- ',
                    langPath: process.env.TESSDATA_PREFIX,
                    corePath: this.corePath,
                });
                if (process.env.OCR_DEBUG === '1' && i < 2) {
                    const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 400);
                    this.logger.debug(`OCR sample (page ${i + 1}): ${snippet}`);
                }
                const extracted = parseProductsFromOcrText(text);
                products.push(...extracted);
            }
        }
        const uniqueProducts = Array.from(new Map(products.map(p => [p.name.toLowerCase(), p])).values());
        this.logger.info(`Extracted ${uniqueProducts.length} unique products`);
        return uniqueProducts;
    }
    async attachCroppedProductImages(products) {
        if (!products.length)
            return products;
        await this.ensureProductImageBucket();
        const updated = [];
        for (const product of products) {
            const bbox = product.image_bbox;
            const sourceImageUrl = product.page_image_url || product.image_url;
            if (!bbox || !sourceImageUrl) {
                updated.push(product);
                continue;
            }
            try {
                const built = await this.buildCroppedImage(sourceImageUrl, bbox);
                if (!built) {
                    updated.push(product);
                    continue;
                }
                const publicUrl = await this.uploadCroppedImage(built.buffer, built.objectPath);
                if (!publicUrl) {
                    updated.push(product);
                    continue;
                }
                updated.push({
                    ...product,
                    image_url: publicUrl,
                    page_image_url: sourceImageUrl,
                });
            }
            catch (error) {
                this.logger.warn(`Failed to crop/upload image for "${product.name}": ${error?.message || String(error)}`);
                updated.push(product);
            }
        }
        return updated;
    }
    async ensureProductImageBucket() {
        if (this.productImageBucketEnsured)
            return;
        try {
            const { error: getError } = await supabase.storage.getBucket(this.productImageBucket);
            if (getError) {
                const { error: createError } = await supabase.storage.createBucket(this.productImageBucket, {
                    public: true,
                    fileSizeLimit: '5MB',
                    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
                });
                if (createError && !/already exists/i.test(createError.message || '')) {
                    this.logger.warn(`Could not create bucket "${this.productImageBucket}": ${createError.message}`);
                }
            }
        }
        catch (error) {
            this.logger.warn(`Could not verify storage bucket "${this.productImageBucket}": ${error?.message || String(error)}`);
        }
        finally {
            this.productImageBucketEnsured = true;
        }
    }
    async buildCroppedImage(pageImageUrl, bbox) {
        const isFiniteBox = [bbox.x, bbox.y, bbox.width, bbox.height].every((value) => Number.isFinite(value));
        if (!isFiniteBox)
            return null;
        const normX = Math.min(Math.max(bbox.x, 0), 1);
        const normY = Math.min(Math.max(bbox.y, 0), 1);
        const normW = Math.min(Math.max(bbox.width, 0), 1);
        const normH = Math.min(Math.max(bbox.height, 0), 1);
        if (normW <= 0 || normH <= 0)
            return null;
        const response = await fetch(pageImageUrl);
        if (!response.ok)
            return null;
        const pageBuffer = Buffer.from(await response.arrayBuffer());
        const image = sharp(pageBuffer, { failOn: 'none' });
        const metadata = await image.metadata();
        const width = metadata.width || 0;
        const height = metadata.height || 0;
        if (width <= 0 || height <= 0)
            return null;
        const left = Math.max(0, Math.floor(normX * width));
        const top = Math.max(0, Math.floor(normY * height));
        const cropWidth = Math.max(1, Math.floor(normW * width));
        const cropHeight = Math.max(1, Math.floor(normH * height));
        const safeWidth = Math.min(cropWidth, width - left);
        const safeHeight = Math.min(cropHeight, height - top);
        if (safeWidth <= 0 || safeHeight <= 0)
            return null;
        const croppedBuffer = await image
            .extract({ left, top, width: safeWidth, height: safeHeight })
            .jpeg({ quality: 85 })
            .toBuffer();
        const hash = createHash('sha1')
            .update(`${pageImageUrl}|${normX}|${normY}|${normW}|${normH}`)
            .digest('hex');
        return {
            buffer: croppedBuffer,
            objectPath: `mu-catalogues/${hash}.jpg`,
        };
    }
    async uploadCroppedImage(imageBuffer, objectPath) {
        const { error } = await supabase.storage
            .from(this.productImageBucket)
            .upload(objectPath, imageBuffer, {
            contentType: 'image/jpeg',
            upsert: true,
            cacheControl: '31536000',
        });
        if (error) {
            this.logger.warn(`Failed to upload cropped image "${objectPath}": ${error.message}`);
            return null;
        }
        const { data } = supabase.storage.from(this.productImageBucket).getPublicUrl(objectPath);
        return data?.publicUrl || null;
    }
    // ======================================================
    // PARSE PRODUCTS FROM OCR TEXT
    // ======================================================
    // ======================================================
    // SCRAPE PRODUCTS
    // ======================================================
    async scrapeProducts(catalogueUrl) {
        return this.extractProductsWithOCR(catalogueUrl);
    }
    // ======================================================
    // SCRAPE AND SAVE
    // ======================================================
    async scrapeAndSave(retailerSlug, websiteUrl) {
        const catalogue = await this.getLatestCatalogue(retailerSlug);
        if (!catalogue)
            throw new Error("No catalogue found");
        const products = await this.scrapeProducts(catalogue.url);
        if (products.length === 0)
            throw new Error("No products extracted");
        const retailer_id = await this.db.getOrCreateRetailer(retailerSlug, websiteUrl, `${retailerSlug} Mauritius`);
        const supermarket_id = await this.db.getSupermarket(retailer_id);
        const fallbackDate = new Date().toISOString().split('T')[0];
        const dealStartDate = catalogue.validFrom || fallbackDate;
        const dealEndDate = catalogue.validTo || fallbackDate;
        const pamphlet_id = await this.db.getOrCreatePamphlet(retailer_id, catalogue.url, dealStartDate, dealEndDate, catalogue.title, 'processed');
        const result = await this.db.saveScrapedData(retailer_id, supermarket_id || 0, products, 'mu-catalogues.com', dealStartDate, dealEndDate, pamphlet_id);
        return result;
    }
    async scrollPageForImages(page, steps = 8) {
        for (let i = 0; i < steps; i++) {
            await page.keyboard.press('PageDown');
            await new Promise(resolve => setTimeout(resolve, 350));
        }
    }
    extractBrochureImageUrlsFromHtml(html, brochureRegex) {
        const $ = cheerio.load(html);
        const urls = new Set();
        const addUrl = (value) => {
            if (!value)
                return;
            const trimmed = value.trim();
            if (brochureRegex.test(trimmed)) {
                urls.add(trimmed);
            }
        };
        const addSrcSet = (value) => {
            if (!value)
                return;
            value.split(',').forEach((entry) => {
                const url = entry.trim().split(' ')[0];
                addUrl(url);
            });
        };
        $('img').each((_, img) => {
            const el = $(img);
            addUrl(el.attr('src'));
            addUrl(el.attr('data-src'));
            addUrl(el.attr('data-original'));
            addUrl(el.attr('data-lazy'));
            addSrcSet(el.attr('srcset'));
            addSrcSet(el.attr('data-srcset'));
        });
        $('source').each((_, source) => {
            const el = $(source);
            addSrcSet(el.attr('srcset'));
            addSrcSet(el.attr('data-srcset'));
        });
        return Array.from(urls);
    }
    // ======================================================
    // HELPERS
    // ======================================================
    parseDate(day, month, year) {
        const months = {
            january: '01', february: '02', march: '03',
            april: '04', may: '05', june: '06',
            july: '07', august: '08', september: '09',
            october: '10', november: '11', december: '12'
        };
        return `${year}-${months[month.toLowerCase()]}-${day.padStart(2, '0')}`;
    }
    async extractDatesFromLeafletPage(catalogueUrl) {
        try {
            const html = await this.utils.fetchPage(catalogueUrl.replace(this.baseUrl, ''));
            const $ = cheerio.load(html);
            const dateRegex = /(\d{1,2}\s+\w+\s+\d{4})\s*-\s*(\d{1,2}\s+\w+\s+\d{4})/;
            const titleText = $('h1, h2').first().text().trim();
            let dateMatch = titleText.match(dateRegex);
            if (!dateMatch) {
                const headerText = $('[class*="catalog"], [class*="leaflet"], [class*="brochure"], .page-title')
                    .text()
                    .replace(/\s+/g, ' ')
                    .trim();
                dateMatch = headerText.match(dateRegex);
            }
            if (!dateMatch) {
                const pageText = $('body').text().replace(/\s+/g, ' ').trim();
                dateMatch = pageText.match(dateRegex);
            }
            if (!dateMatch)
                return null;
            return {
                validFrom: new Date(dateMatch[1]).toISOString().split('T')[0],
                validTo: new Date(dateMatch[2]).toISOString().split('T')[0],
            };
        }
        catch (error) {
            this.logger.warn(`Failed to extract dates from leaflet page: ${error.message}`);
            return null;
        }
    }
}
//# sourceMappingURL=mu-catalogues-scraper.js.map