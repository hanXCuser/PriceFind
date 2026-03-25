import axios, { AxiosInstance } from 'axios';
import https from 'https';
import { ScraperConfig } from './types';

export interface LogContext {
  scraper: string;
  step?: string;
}

export class ScraperLogger {
  private context: LogContext;

  constructor(context: LogContext) {
    this.context = context;
  }

  withStep(step: string): ScraperLogger {
    return new ScraperLogger({ ...this.context, step });
  }

  info(message: string): void {
    console.log(this.format('info', message));
  }

  warn(message: string): void {
    console.warn(this.format('warn', message));
  }

  error(message: string, error?: unknown): void {
    if (error instanceof Error) {
      console.error(this.format('error', `${message} | ${error.message}`));
      return;
    }
    if (error) {
      console.error(this.format('error', `${message} | ${String(error)}`));
      return;
    }
    console.error(this.format('error', message));
  }

  debug(message: string): void {
    if (process.env.SCRAPER_DEBUG === '1') {
      console.log(this.format('debug', message));
    }
  }

  private format(level: 'info' | 'warn' | 'error' | 'debug', message: string): string {
    const step = this.context.step ? `:${this.context.step}` : '';
    return `[${this.context.scraper}${step}] ${level.toUpperCase()}: ${message}`;
  }
}

export class ScraperUtils {
  private axiosInstance: AxiosInstance;

  constructor(config: ScraperConfig) {
    const allowInsecure = Boolean(config.insecureTLS) || Boolean(process.env.SCRAPER_INSECURE_TLS);
    this.axiosInstance = axios.create({
      baseURL: config.baseUrl,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
        ...config.headers,
      },
      timeout: config.timeout || 30000,
      httpsAgent: allowInsecure ? new https.Agent({ rejectUnauthorized: false }) : undefined,
    });
  }

  async fetchPage(url: string, retries = 3): Promise<string> {
    for (let i = 0; i < retries; i++) {
      try {
        const response = await this.axiosInstance.get(url);
        return response.data;
      } catch (error) {
        if (i === retries - 1) throw error;
        await this.delay(1000 * (i + 1));
      }
    }
    throw new Error('Failed to fetch page after retries');
  }

  async fetchJson<T>(url: string, retries = 3): Promise<T> {
    for (let i = 0; i < retries; i++) {
      try {
        const response = await this.axiosInstance.get<T>(url);
        return response.data;
      } catch (error) {
        if (i === retries - 1) throw error;
        await this.delay(1000 * (i + 1));
      }
    }
    throw new Error('Failed to fetch JSON after retries');
  }

  async postJson<T>(url: string, data: any, retries = 3): Promise<T> {
    for (let i = 0; i < retries; i++) {
      try {
        const response = await this.axiosInstance.post<T>(url, data);
        return response.data;
      } catch (error) {
        if (i === retries - 1) throw error;
        await this.delay(1000 * (i + 1));
      }
    }
    throw new Error('Failed to post JSON after retries');
  }

  delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  extractPrice(priceString: string): number {
    // Remove currency symbols and convert to number
    const cleaned = priceString.replace(/[^0-9.,]/g, '').replace(',', '.');
    return parseFloat(cleaned) || 0;
  }

  generateProductId(supermarket: string, productName: string): string {
    const hash = this.simpleHash(`${supermarket}-${productName}`);
    return `${supermarket.toLowerCase()}-${hash}`;
  }

  private simpleHash(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }

  sanitizeText(text: string): string {
    return text.trim().replace(/\s+/g, ' ');
  }
}