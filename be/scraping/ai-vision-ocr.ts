import fs from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

import { ScrapedProduct } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AiOcrInput {
  retailer: string;
  pages: Array<{ image_url: string }>;
  model?: string;
  api_key_env?: string;
}

interface AiOcrOutput {
  products?: ScrapedProduct[];
  error?: string;
  details?: string;
}

function resolvePythonBin(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;

  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(localAppData, 'Programs', 'Python', 'Python312', 'python.exe'),
    path.join(localAppData, 'Programs', 'Python', 'Python311', 'python.exe'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  return 'python';
}

function runPython(scriptPath: string, inputPath: string): Promise<string> {
  const pythonBin = resolvePythonBin();
  const args = pythonBin.toLowerCase().endsWith('\\py') || pythonBin.toLowerCase() === 'py'
    ? ['-3', scriptPath, inputPath]
    : [scriptPath, inputPath];

  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(`Python exited with code ${code}. ${stderr || stdout}`));
    });

    child.on('error', (err) => reject(err));
  });
}

export async function extractProductsWithAiVision(
  retailer: string,
  imageUrls: string[]
): Promise<ScrapedProduct[]> {
  if (!imageUrls.length) return [];

  const scriptPath = path.join(__dirname, 'python', 'api.py');
  const tempPath = path.join(
    os.tmpdir(),
    `ai-ocr-input-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );

  const payload: AiOcrInput = {
    retailer,
    model: process.env.AI_OCR_MODEL,
    api_key_env: process.env.AI_OCR_API_KEY_ENV || 'OPENAI_API_KEY',
    pages: imageUrls.map((image_url) => ({ image_url })),
  };

  await fs.writeFile(tempPath, JSON.stringify(payload), 'utf-8');

  try {
    const raw = await runPython(scriptPath, tempPath);
    const output = JSON.parse(raw) as AiOcrOutput;

    if (output.error) {
      throw new Error(output.details ? `${output.error}: ${output.details}` : output.error);
    }

    const products = output.products || [];
    return products
      .filter((p) => typeof p.name === 'string' && p.name.trim().length > 0)
      .map((p) => ({
        ...p,
        image_url: p.image_url && p.image_url.startsWith('data:') ? undefined : p.image_url,
      }));
  } finally {
    await fs.unlink(tempPath).catch(() => {});
  }
}


