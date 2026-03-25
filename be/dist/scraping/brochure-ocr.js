import Tesseract from 'tesseract.js';
import puppeteer from 'puppeteer';
import * as fs from 'fs';
import { createHash } from 'crypto';
import * as path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { ScraperLogger } from './utils';
import { extractProductsWithAiVision } from './ai-vision-ocr.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
function resolveLstmCorePath(logger) {
    const envPath = process.env.TESSERACT_CORE_PATH;
    const defaultPath = path.resolve(process.cwd(), 'node_modules', 'tesseract.js-core', 'tesseract-core-lstm.wasm.js');
    const candidate = envPath || defaultPath;
    if (fs.existsSync(candidate)) {
        return candidate;
    }
    logger?.warn('LSTM core not found; OCR may fall back');
    return undefined;
}
export class BrochureOCRProcessor {
    browser = null;
    logger = new ScraperLogger({ scraper: 'brochure-ocr' });
    buildViewerUrl(catalogueUrl, validFrom) {
        try {
            const url = new URL(catalogueUrl);
            const slugMatch = url.pathname.match(/\/(.+?)-catalogues\/(.+?)-catalogue/);
            if (!slugMatch)
                return null;
            const retailerSlug = slugMatch[1];
            const dateStamp = validFrom || '';
            if (!dateStamp)
                return null;
            return `${url.origin}/viewer/${retailerSlug}-catalogue-${dateStamp}/index.html`;
        }
        catch {
            return null;
        }
    }
    /**
     * Process a Paperturn brochure URL and extract products using OCR
     */
    async processBrochure(url, dealTitle, maxPages = 5, validFrom) {
        this.logger.info(`Starting OCR processing for: ${url}`);
        const products = [];
        try {
            // Launch browser
            const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
            this.browser = await puppeteer.launch({
                headless: true,
                executablePath: executablePath || undefined,
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
            });
            const page = await this.browser.newPage();
            await page.setViewport({ width: 1920, height: 1080 });
            const directViewerUrl = this.buildViewerUrl(url, validFrom);
            // Navigate to brochure
            this.logger.info('Loading brochure page...');
            await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
            // Prefer direct viewer link when available
            if (!url.includes('/viewer/')) {
                const viewerHref = await page
                    .$$eval('a', (links) => links
                    .map((link) => link.href)
                    .find((href) => href && href.includes('/viewer/')))
                    .catch(() => null);
                if (viewerHref) {
                    this.logger.info(`Navigating to viewer link: ${viewerHref}`);
                    await page.goto(viewerHref, { waitUntil: 'networkidle2', timeout: 30000 });
                }
            }
            // If the brochure is embedded, navigate directly to the viewer iframe
            const iframeSrc = await page
                .$$eval('iframe', (frames) => frames
                .map((frame) => frame.src)
                .filter((src) => src &&
                !/doubleclick|googlesyndication|adservice|googletagmanager|gtm/i.test(src))
                .find((src) => src &&
                /(mu-catalogues|paperturn|flipbook|viewer|catalogue)/i.test(src)))
                .catch(() => null);
            if (iframeSrc) {
                this.logger.info(`Navigating to embedded viewer: ${iframeSrc}`);
                await page.goto(iframeSrc, { waitUntil: 'networkidle2', timeout: 30000 });
            }
            else {
                // Fallback: look for a viewer URL embedded in the HTML
                const html = await page.content();
                const viewerMatch = html.match(/\/viewer\/[^"']+?index\.html/i);
                if (viewerMatch) {
                    const viewerUrl = new URL(viewerMatch[0], url).toString();
                    this.logger.info(`Navigating to viewer link: ${viewerUrl}`);
                    await page.goto(viewerUrl, { waitUntil: 'networkidle2', timeout: 30000 });
                }
                else if (directViewerUrl) {
                    this.logger.info(`Navigating to guessed viewer: ${directViewerUrl}`);
                    await page.goto(directViewerUrl, { waitUntil: 'networkidle2', timeout: 30000 });
                }
            }
            const viewerSelector = '.flipbook-container canvas.page-canvas, .mag-canvas, .paperturn-page, canvas';
            // Wait for viewer to load
            await page.waitForSelector(viewerSelector, { timeout: 15000 }).catch(() => {
                this.logger.warn('Viewer elements not found, continuing...');
            });
            // Give it extra time to render
            await new Promise(resolve => setTimeout(resolve, 3000));
            // Process pages
            let lastTextKey = '';
            let lastImageHash = '';
            const ocrProvider = (process.env.SCRAPER_OCR_PROVIDER || 'ai').toLowerCase();
            for (let pageNum = 0; pageNum < maxPages; pageNum++) {
                this.logger.info(`Processing page ${pageNum + 1}/${maxPages}...`);
                try {
                    // Prefer the actual canvas/page element if present
                    const viewerElement = await page.$(viewerSelector);
                    const screenshot = viewerElement
                        ? await viewerElement.screenshot({ type: 'png' })
                        : await page.screenshot({ type: 'png', fullPage: false });
                    // Convert Uint8Array to Buffer
                    const screenshotBuffer = Buffer.from(screenshot);
                    const imageHash = createHash('sha1').update(screenshotBuffer).digest('hex');
                    if (pageNum > 0 && imageHash === lastImageHash) {
                        this.logger.warn('Same page image detected, stopping to avoid duplicates');
                        break;
                    }
                    lastImageHash = imageHash;
                    // Debug: Save screenshot for inspection
                    const debugDir = path.join(__dirname, 'winners', 'debug-screenshots');
                    if (!fs.existsSync(debugDir)) {
                        fs.mkdirSync(debugDir, { recursive: true });
                    }
                    const screenshotPath = path.join(debugDir, `page-${pageNum + 1}.png`);
                    fs.writeFileSync(screenshotPath, screenshotBuffer);
                    this.logger.debug(`Saved screenshot: ${screenshotPath}`);
                    let pageProducts = [];
                    if (ocrProvider === 'ai') {
                        const imageDataUrl = `data:image/png;base64,${screenshotBuffer.toString('base64')}`;
                        pageProducts = await extractProductsWithAiVision('winners', [imageDataUrl]);
                        // Do not persist huge data URLs as product images.
                        pageProducts = pageProducts.map((p) => ({
                            ...p,
                            image_url: p.image_url || url,
                        }));
                    }
                    else {
                        // Perform OCR on the screenshot
                        const text = await this.performOCR(screenshotBuffer);
                        // Debug: Show extracted text
                        if (text.trim().length > 0) {
                            this.logger.debug(`Extracted text (${text.length} chars): ${text.substring(0, 200)}...`);
                        }
                        else {
                            this.logger.warn(`No text extracted from page ${pageNum + 1}`);
                        }
                        const textKey = text.replace(/\s+/g, ' ').trim().toLowerCase();
                        if (pageNum === 0 && /page\s+(doesn['’]?t|does\s+not)\s+exist|page\s+which\s+you\s+are\s+looking\s+for/i.test(text)) {
                            this.logger.warn('Viewer returned an error page, stopping OCR');
                            break;
                        }
                        if (pageNum > 0 && textKey && textKey === lastTextKey) {
                            this.logger.warn('Same page content detected, stopping to avoid duplicates');
                            break;
                        }
                        lastTextKey = textKey;
                        // Extract products from OCR text
                        pageProducts = this.extractProductsFromText(text);
                    }
                    // Set dealTitle for all products from this brochure
                    pageProducts.forEach(p => p.dealTitle = dealTitle);
                    products.push(...pageProducts);
                    this.logger.info(`Found ${pageProducts.length} products on page ${pageNum + 1}`);
                    // Try to navigate to next page
                    if (pageNum < maxPages - 1) {
                        const navigated = await this.navigateToNextPage(page, viewerElement ?? undefined);
                        if (!navigated) {
                            this.logger.warn('Could not navigate to next page, stopping');
                            break;
                        }
                        await new Promise(resolve => setTimeout(resolve, 2000)); // Wait for page to render
                    }
                }
                catch (error) {
                    this.logger.error(`Error processing page ${pageNum + 1}`, error);
                    break;
                }
            }
            await this.browser.close();
            this.browser = null;
            this.logger.info(`OCR completed: ${products.length} total products found`);
            return products;
        }
        catch (error) {
            this.logger.error('OCR processing failed', error);
            if (this.browser) {
                await this.browser.close();
                this.browser = null;
            }
            return [];
        }
    }
    /**
     * Perform OCR on an image buffer with preprocessing
     */
    async performOCR(imageBuffer) {
        try {
            const preprocessedBuffer = await preprocessImageForOcr(imageBuffer, {
                logger: this.logger.withStep('preprocess'),
            });
            const { data } = await Tesseract.recognize(preprocessedBuffer, 'eng', {
                tessedit_pageseg_mode: '6',
                tessedit_ocr_engine_mode: '1',
                tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%.,/()\- ',
                langPath: process.env.TESSDATA_PREFIX,
                logger: () => { }, // Suppress tesseract logs
            });
            return data.text;
        }
        catch (error) {
            this.logger.error('OCR recognition failed', error);
            return '';
        }
    }
    /**
     * Navigate to next page in Paperturn viewer
     */
    async navigateToNextPage(page, viewerElement) {
        try {
            // Try multiple methods to navigate to next page
            // Method 1: Click next button
            const nextButtonSelectors = [
                '.flipbook-controls button.next',
                '.mag-next',
                '.next-page',
                'button[aria-label*="next"]',
                'a[aria-label*="next"]',
                '.paperturn-next',
            ];
            for (const selector of nextButtonSelectors) {
                const button = await page.$(selector);
                if (button) {
                    await button.click();
                    return true;
                }
            }
            // Method 1b: Some viewers reverse controls (try prev button)
            const prevButtonSelectors = [
                '.flipbook-controls button.prev',
                '.mag-prev',
                '.prev-page',
                'button[aria-label*="prev"]',
                'a[aria-label*="prev"]',
                '.paperturn-prev',
            ];
            for (const selector of prevButtonSelectors) {
                const button = await page.$(selector);
                if (button) {
                    await button.click();
                    return true;
                }
            }
            // Method 2: Use keyboard arrow key
            await page.keyboard.press('ArrowRight');
            return true;
            // Method 3: Click right side of the viewer element
            if (viewerElement) {
                const box = await viewerElement.boundingBox();
                if (box) {
                    const clickX = box.x + box.width * 0.85;
                    const clickY = box.y + box.height * 0.5;
                    await page.mouse.click(clickX, clickY, { delay: 50 });
                    return true;
                }
            }
            // Method 4: Drag to flip page
            if (viewerElement) {
                const box = await viewerElement.boundingBox();
                if (box) {
                    const startX = box.x + box.width * 0.85;
                    const startY = box.y + box.height * 0.5;
                    const endX = box.x + box.width * 0.15;
                    await page.mouse.move(startX, startY);
                    await page.mouse.down();
                    await page.mouse.move(endX, startY, { steps: 12 });
                    await page.mouse.up();
                    return true;
                }
            }
        }
        catch (error) {
            return false;
        }
    }
    /**
     * Extract products from OCR text
     */
    extractProductsFromText(text) {
        const products = [];
        const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            // Look for price patterns - more flexible matching
            // Match: Rs 123, Rs 123.45, MUR 123, or standalone numbers like 199.95
            const priceMatch = line.match(/(?:Rs|MUR)?\s*(\d+(?:[.,]\d{2})?)/i) ||
                line.match(/\b(\d{2,4}(?:\.\d{2})?)\b/); // Matches 99, 99.95, 199.95
            if (priceMatch) {
                const priceStr = priceMatch[1].replace(',', '.');
                const price = parseFloat(priceStr);
                // Filter out unrealistic prices
                if (price < 10 || price > 10000)
                    continue;
                // Try to find product name in previous lines or same line
                let productName = '';
                let searchLines = [];
                // Collect potential product name lines (look back up to 3 lines)
                const lookBackLines = Math.min(3, i);
                for (let j = i - lookBackLines; j < i; j++) {
                    if (j >= 0) {
                        searchLines.push(lines[j]);
                    }
                }
                // Also check same line before price
                const beforePrice = line.substring(0, priceMatch.index).trim();
                if (beforePrice.length > 3) {
                    searchLines.push(beforePrice);
                }
                // Find the best product name candidate
                for (const candidate of searchLines.reverse()) {
                    if (this.isValidProductName(candidate)) {
                        productName = candidate;
                        break;
                    }
                }
                // If no valid name found, skip this product
                if (!productName)
                    continue;
                // Look for original price nearby (strikethrough/was price)
                let originalPrice;
                let discount;
                // Check next line for another price (might be original price)
                if (i < lines.length - 1) {
                    const nextLine = lines[i + 1];
                    const nextPriceMatch = nextLine.match(/\b(\d{2,4}(?:\.\d{2})?)\b/);
                    if (nextPriceMatch) {
                        const nextPrice = parseFloat(nextPriceMatch[1]);
                        if (nextPrice > price && nextPrice < 10000) {
                            originalPrice = nextPrice;
                        }
                    }
                }
                // Look for multiple prices on same line
                const allPrices = [...line.matchAll(/\b(\d{2,4}(?:\.\d{2})?)\b/g)]
                    .map(m => parseFloat(m[1]))
                    .filter(p => p >= 10 && p < 10000);
                if (allPrices.length === 2) {
                    // Two prices on same line - likely sale price and original price
                    const [first, second] = allPrices;
                    if (second > first) {
                        originalPrice = second;
                    }
                    else if (first > second) {
                        originalPrice = first;
                    }
                }
                // Look for discount percentage
                const discountMatch = line.match(/(\d+)%\s*(?:off|discount|save|OFF)/i);
                if (discountMatch) {
                    discount = parseInt(discountMatch[1]);
                    // Calculate original price if we have discount but not original price
                    if (!originalPrice && discount > 0 && discount < 100) {
                        originalPrice = Math.round((price / (1 - discount / 100)) * 100) / 100;
                    }
                }
                // Calculate discount if we have both prices but no discount
                if (originalPrice && !discount && originalPrice > price) {
                    discount = Math.round(((originalPrice - price) / originalPrice) * 100);
                }
                const cleanedName = this.cleanProductName(productName);
                // Final validation before adding
                if (this.isValidProductName(cleanedName) && price > 0) {
                    // Debug logging for price extraction
                    if (originalPrice) {
                        this.logger.debug(`Product: ${cleanedName.substring(0, 30)}... | Sale: Rs ${price} | Original: Rs ${originalPrice} | Discount: ${discount}%`);
                    }
                    else {
                        this.logger.debug(`Product: ${cleanedName.substring(0, 30)}... | Price: Rs ${price} (no original price found)`);
                    }
                    products.push({
                        name: cleanedName,
                        salePrice: price,
                        originalPrice,
                        discount,
                        category: this.categorizeProduct(productName),
                    });
                }
            }
        }
        return products;
    }
    /**
     * Validate if text looks like a valid product name
     */
    isValidProductName(text) {
        if (!text || text.length < 5)
            return false;
        // Skip if it's a date pattern
        if (text.match(/^\d{1,2}\s+(?:AU|FEVRIER|FEBRUARY|JANVIER|MARS|AVRIL)/i))
            return false;
        // Skip if it looks like a page header/footer
        if (text.match(/^(search|overview|download|print|share|accessibility|winners|tribeca)/i))
            return false;
        // Skip if it's mostly special characters or numbers
        const alphaCount = (text.match(/[a-zA-Z]/g) || []).length;
        const totalChars = text.replace(/\s/g, '').length;
        if (totalChars > 0 && alphaCount / totalChars < 0.4)
            return false;
        // Skip if it has too many consecutive special chars
        if (text.match(/[^\w\s]{3,}/))
            return false;
        // Skip single words that are too short
        const words = text.split(/\s+/);
        if (words.length === 1 && words[0].length < 5)
            return false;
        // Must have at least one word with 3+ letters
        const hasValidWord = words.some(word => word.replace(/[^a-zA-Z]/g, '').length >= 3);
        if (!hasValidWord)
            return false;
        return true;
    }
    /**
     * Clean and normalize product name
     */
    cleanProductName(name) {
        return name
            .replace(/[^\w\s-]/g, ' ') // Remove special chars except hyphens
            .replace(/\s+/g, ' ') // Collapse multiple spaces
            .trim()
            .toUpperCase();
    }
    /**
     * Simple category detection
     */
    categorizeProduct(name) {
        const nameLower = name.toLowerCase();
        const categories = {
            'Dairy': ['milk', 'cheese', 'butter', 'yogurt', 'cream'],
            'Beverages': ['juice', 'drink', 'water', 'tea', 'coffee', 'soda'],
            'Meat & Poultry': ['chicken', 'beef', 'pork', 'meat'],
            'Bakery': ['bread', 'buns', 'rolls'],
            'Fresh Produce': ['fruit', 'vegetable', 'lettuce', 'tomato'],
            'Pantry': ['pasta', 'rice', 'flour', 'sugar', 'oil'],
            'Snacks': ['chips', 'biscuits', 'cookies', 'crackers'],
            'Personal Care': ['soap', 'shampoo', 'toothpaste'],
        };
        for (const [category, keywords] of Object.entries(categories)) {
            if (keywords.some(keyword => nameLower.includes(keyword))) {
                return category;
            }
        }
        return 'Other';
    }
}
export async function preprocessImageForOcr(imageBuffer, options = {}) {
    const maxWidth = options.maxWidth ?? 3000;
    const logger = options.logger;
    const image = sharp(imageBuffer, { failOnError: false });
    const metadata = await image.metadata();
    const baseWidth = metadata.width ?? 1200;
    const targetWidth = Math.min(Math.max(baseWidth * 2, 2000), maxWidth);
    const resized = await image
        .resize({
        width: targetWidth,
        withoutEnlargement: false,
        kernel: sharp.kernel.lanczos3,
    })
        .grayscale()
        .normalize()
        .sharpen({ sigma: 1 })
        .linear(1.2, -20)
        .toBuffer();
    const angle = await detectSkewAngle(resized, logger);
    if (Math.abs(angle) >= 0.1) {
        logger?.debug(`Detected skew angle: ${angle.toFixed(2)} degrees`);
    }
    return sharp(resized)
        .rotate(angle, { background: { r: 255, g: 255, b: 255, alpha: 1 } })
        .threshold(180)
        .toBuffer();
}
async function detectSkewAngle(imageBuffer, logger) {
    try {
        const osdBuffer = await sharp(imageBuffer)
            .resize({ width: 1200, withoutEnlargement: true, fit: 'inside' })
            .toBuffer();
        const { data } = await Tesseract.recognize(osdBuffer, 'osd', {
            tessedit_pageseg_mode: '0',
            tessedit_ocr_engine_mode: '1',
            langPath: process.env.TESSDATA_PREFIX,
            logger: () => { },
        });
        const result = data;
        const angleCandidates = [
            result?.orientation?.deg,
            result?.rotate,
            result?.orientation_degrees,
        ];
        const angle = angleCandidates.find((value) => Number.isFinite(value));
        const normalized = typeof angle === 'number' ? angle : 0;
        if (Math.abs(normalized) > 15) {
            logger?.warn(`Skipping extreme deskew angle: ${normalized}`);
            return 0;
        }
        return normalized;
    }
    catch (error) {
        logger?.warn('Deskew detection failed; continuing without deskew');
        return 0;
    }
}
//# sourceMappingURL=brochure-ocr.js.map