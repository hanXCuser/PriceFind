import axios from 'axios';
import https from 'https';
export class ScraperLogger {
    context;
    constructor(context) {
        this.context = context;
    }
    withStep(step) {
        return new ScraperLogger({ ...this.context, step });
    }
    info(message) {
        console.log(this.format('info', message));
    }
    warn(message) {
        console.warn(this.format('warn', message));
    }
    error(message, error) {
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
    debug(message) {
        if (process.env.SCRAPER_DEBUG === '1') {
            console.log(this.format('debug', message));
        }
    }
    format(level, message) {
        const step = this.context.step ? `:${this.context.step}` : '';
        return `[${this.context.scraper}${step}] ${level.toUpperCase()}: ${message}`;
    }
}
export class ScraperUtils {
    axiosInstance;
    constructor(config) {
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
    async fetchPage(url, retries = 3) {
        for (let i = 0; i < retries; i++) {
            try {
                const response = await this.axiosInstance.get(url);
                return response.data;
            }
            catch (error) {
                if (i === retries - 1)
                    throw error;
                await this.delay(1000 * (i + 1));
            }
        }
        throw new Error('Failed to fetch page after retries');
    }
    async fetchJson(url, retries = 3) {
        for (let i = 0; i < retries; i++) {
            try {
                const response = await this.axiosInstance.get(url);
                return response.data;
            }
            catch (error) {
                if (i === retries - 1)
                    throw error;
                await this.delay(1000 * (i + 1));
            }
        }
        throw new Error('Failed to fetch JSON after retries');
    }
    async postJson(url, data, retries = 3) {
        for (let i = 0; i < retries; i++) {
            try {
                const response = await this.axiosInstance.post(url, data);
                return response.data;
            }
            catch (error) {
                if (i === retries - 1)
                    throw error;
                await this.delay(1000 * (i + 1));
            }
        }
        throw new Error('Failed to post JSON after retries');
    }
    delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
    extractPrice(priceString) {
        // Remove currency symbols and convert to number
        const cleaned = priceString.replace(/[^0-9.,]/g, '').replace(',', '.');
        return parseFloat(cleaned) || 0;
    }
    generateProductId(supermarket, productName) {
        const hash = this.simpleHash(`${supermarket}-${productName}`);
        return `${supermarket.toLowerCase()}-${hash}`;
    }
    simpleHash(str) {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = (hash << 5) - hash + char;
            hash = hash & hash;
        }
        return Math.abs(hash).toString(36);
    }
    sanitizeText(text) {
        return text.trim().replace(/\s+/g, ' ');
    }
}
//# sourceMappingURL=utils.js.map