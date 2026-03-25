import axios from 'axios';
import * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer';
import Tesseract from 'tesseract.js';

import { DatabaseService } from '../database.js';
import { ScrapedProduct, ScraperResult } from '../types.js';
import { extractProductsWithAiVision } from '../ai-vision-ocr.js';

export class IntermartScraper {
  private website = 'https://intermartmauritius.com/nos-activites/notre-offre/promotions-2/';
  private tempDir = path.join(__dirname, 'temp-pdfs');
  private db: DatabaseService;

  constructor() {
    this.db = new DatabaseService();
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }
  }

  async findLatestBrochureURL(): Promise<string | null> {
    try {
      const response = await axios.get(this.website);
      const $ = cheerio.load(response.data);

      const catalogImages = $('a[href*="PAGE-"]')
        .map((_, el) => $(el).attr('href'))
        .get()
        .filter((src) => src && src.includes('wp-content/uploads') && src.includes('2026'))
        .sort();

      if (catalogImages.length > 0) {
        return `IMAGES:${JSON.stringify(catalogImages)}`;
      }

      const imgTags = $('img[src*="PAGE-"]')
        .map((_, el) => $(el).attr('src'))
        .get()
        .filter((src) => src && src.includes('wp-content/uploads') && src.includes('2026'))
        .sort();

      if (imgTags.length > 0) {
        return `IMAGES:${JSON.stringify(imgTags)}`;
      }

      const pdfLink = $('a[href*=".pdf"]').filter((_, el) => {
        const href = $(el).attr('href') || '';
        return href.includes('INTERMART') || href.includes('BROCHURE');
      }).first();

      if (pdfLink.length > 0) {
        return pdfLink.attr('href') || null;
      }

      return null;
    } catch (error: any) {
      console.error(`Error finding brochure: ${error.message}`);
      return null;
    }
  }

  async downloadPDF(pdfUrl: string): Promise<string> {
    const fileName = `intermarkt-brochure-${Date.now()}.pdf`;
    const filePath = path.join(this.tempDir, fileName);

    const response = await axios.get(pdfUrl, {
      responseType: 'arraybuffer',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    fs.writeFileSync(filePath, response.data);
    return filePath;
  }

  async downloadImages(imageUrls: string[]): Promise<Buffer[]> {
    const images: Buffer[] = [];

    for (const imageUrl of imageUrls) {
      try {
        const response = await axios.get(imageUrl, {
          responseType: 'arraybuffer',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
        });
        images.push(Buffer.from(response.data));
      } catch {
        // Continue on per-image failures.
      }
    }

    return images;
  }

  async convertPDFToImages(pdfPath: string): Promise<Buffer[]> {
    try {
      const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      const page = await browser.newPage();
      await page.setViewport({ width: 1200, height: 1600 });

      const pdfBuffer = fs.readFileSync(pdfPath);
      const base64PDF = pdfBuffer.toString('base64');
      const dataUrl = `data:application/pdf;base64,${base64PDF}`;

      await page.goto(dataUrl, { waitUntil: 'networkidle0', timeout: 60000 });
      await new Promise((resolve) => setTimeout(resolve, 5000));

      const screenshot = await page.screenshot({
        fullPage: true,
        type: 'png',
        encoding: 'binary',
      }) as Buffer;

      await browser.close();
      return screenshot.length ? [screenshot] : [];
    } catch {
      return [];
    }
  }

  async performOCR(imageBuffer: Buffer): Promise<string> {
    try {
      const { data: { text } } = await Tesseract.recognize(imageBuffer, 'eng+fra', {
        logger: () => {},
      });
      return text;
    } catch {
      return '';
    }
  }

  parseProducts(text: string): ScrapedProduct[] {
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const products: ScrapedProduct[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const match = line.match(/Rs?\s*(\d+(?:[.,]\d{2})?)/i);
      if (!match) continue;

      const salePrice = parseFloat(match[1].replace(',', '.'));
      if (!Number.isFinite(salePrice) || salePrice <= 0 || salePrice > 5000) continue;

      const name = (lines[i - 1] || lines[i + 1] || '').replace(/[^a-zA-Z0-9\s\-(),.%]/g, '').trim();
      if (!name || name.length < 3) continue;

      const allPrices = (line.match(/Rs?\s*(\d+(?:[.,]\d{2})?)/gi) || [])
        .map((p) => parseFloat(p.replace(/Rs?\s*/i, '').replace(',', '.')))
        .filter((p) => Number.isFinite(p) && p > salePrice && p < salePrice * 3);

      products.push({
        name,
        salePrice,
        originalPrice: allPrices.length ? Math.min(...allPrices) : undefined,
        description: line.substring(0, 200),
      });
    }

    const deduped = new Map<string, ScrapedProduct>();
    for (const p of products) {
      const key = p.name.toLowerCase();
      if (!deduped.has(key)) deduped.set(key, p);
    }

    return Array.from(deduped.values());
  }

  private async extractProductsFromImages(
    images: Buffer[],
    sourceImageUrls?: string[]
  ): Promise<ScrapedProduct[]> {
    const ocrProvider = (process.env.SCRAPER_OCR_PROVIDER || 'ai').toLowerCase();

    if (ocrProvider === 'ai') {
      const aiInputs = sourceImageUrls && sourceImageUrls.length === images.length
        ? sourceImageUrls
        : images.map((img) => `data:image/png;base64,${img.toString('base64')}`);

      const extracted = await extractProductsWithAiVision('intermart', aiInputs);
      return extracted.map((p) => ({
        ...p,
        image_url: p.image_url || sourceImageUrls?.[0],
      }));
    }

    const allProducts: ScrapedProduct[] = [];
    for (const image of images) {
      const text = await this.performOCR(image);
      allProducts.push(...this.parseProducts(text));
    }
    return allProducts;
  }

  async scrapeDeals(): Promise<ScraperResult> {
    const errors: string[] = [];
    const retailer = 'intermart';
    let allProducts: ScrapedProduct[] = [];
    const deals: any[] = [];
    const scrapedAt = new Date();

    try {
      const brochureInfo = await this.findLatestBrochureURL();
      if (!brochureInfo) {
        return { success: false, products: [], deals: [], errors: ['No brochure found'], retailer, scrapedAt };
      }

      let images: Buffer[] = [];
      let sourceImageUrls: string[] | undefined;

      if (brochureInfo.startsWith('IMAGES:')) {
        const imageUrls = JSON.parse(brochureInfo.substring(7));
        sourceImageUrls = imageUrls;
        images = await this.downloadImages(imageUrls);
      } else {
        const pdfPath = await this.downloadPDF(brochureInfo);
        images = await this.convertPDFToImages(pdfPath);
        fs.unlinkSync(pdfPath);
      }

      if (!images.length) {
        return { success: false, products: [], deals: [], errors: ['No images to process'], retailer, scrapedAt };
      }

      allProducts = await this.extractProductsFromImages(images, sourceImageUrls);
      return { success: true, products: allProducts, deals, errors, retailer, scrapedAt };
    } catch (error: any) {
      errors.push(error.message);
      return { success: false, products: [], deals: [], errors, retailer, scrapedAt };
    }
  }

  async scrapeAndSave(
    supermarket_id: number,
    startDate: string,
    endDate: string,
    pdfUrl?: string
  ): Promise<{ success: boolean; productsCreated: number; dealsCreated: number; errors: string[] }> {
    const errors: string[] = [];

    try {
      let images: Buffer[] = [];
      let sourceImageUrls: string[] | undefined;
      let pamphletFileUrl: string | null = null;

      if (pdfUrl) {
        if (pdfUrl.startsWith('IMAGES:')) {
          const imageUrls = JSON.parse(pdfUrl.substring(7));
          sourceImageUrls = imageUrls;
          images = await this.downloadImages(imageUrls);
          pamphletFileUrl = imageUrls[0] || null;
        } else {
          const pdfPath = await this.downloadPDF(pdfUrl);
          images = await this.convertPDFToImages(pdfPath);
          fs.unlinkSync(pdfPath);
          pamphletFileUrl = pdfUrl;
        }
      } else {
        const brochureInfo = await this.findLatestBrochureURL();
        if (!brochureInfo) throw new Error('No brochure found');

        if (brochureInfo.startsWith('IMAGES:')) {
          const imageUrls = JSON.parse(brochureInfo.substring(7));
          sourceImageUrls = imageUrls;
          images = await this.downloadImages(imageUrls);
          pamphletFileUrl = imageUrls[0] || null;
        } else {
          const pdfPath = await this.downloadPDF(brochureInfo);
          images = await this.convertPDFToImages(pdfPath);
          fs.unlinkSync(pdfPath);
          pamphletFileUrl = brochureInfo;
        }
      }

      const allProducts = await this.extractProductsFromImages(images, sourceImageUrls);

      const retailer_id = await this.db.getOrCreateRetailer(
        'Intermarkt',
        'https://intermartmauritius.com/',
        'Intermarkt Mauritius - Your neighborhood supermarket offering quality products at competitive prices'
      );

      const startDateObj = new Date(startDate);
      const endDateObj = new Date(endDate);
      const resolvedPamphletUrl = pamphletFileUrl || this.website;
      const pamphletTitle = `Intermarkt Catalogue ${startDateObj.toISOString().split('T')[0]}`;

      const pamphletId = await this.db.getOrCreatePamphlet(
        retailer_id,
        resolvedPamphletUrl,
        startDateObj.toISOString().split('T')[0],
        endDateObj.toISOString().split('T')[0],
        pamphletTitle,
        'processed'
      );

      const { productsCreated, dealsCreated } = await this.db.saveScrapedData(
        retailer_id,
        supermarket_id,
        allProducts,
        'web_scraping',
        startDateObj.toISOString().split('T')[0],
        endDateObj.toISOString().split('T')[0],
        pamphletId
      );

      return { success: true, productsCreated, dealsCreated, errors };
    } catch (error: any) {
      errors.push(error.message);
      return { success: false, productsCreated: 0, dealsCreated: 0, errors };
    }
  }
}
