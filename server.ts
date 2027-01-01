import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    })
  : null;

interface SmartCropResponse {
  focusX: number;
  focusY: number;
  zoom: number;
  topColor: string;
  bottomColor: string;
  note: string;
  source: 'gemini' | 'local';
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '12mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, aiReady: Boolean(ai)});
  });

  app.post('/api/ai/smart-crop', async (req, res) => {
    try {
      const body = req.body as {
        imageBase64?: string;
        mimeType?: string;
        targetAspect?: string;
      };

      if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
        res.status(400).json({error: 'Falta la imagen para analizar.'});
        return;
      }

      const mimeType =
        body.mimeType === 'image/png' || body.mimeType === 'image/webp'
          ? body.mimeType
          : 'image/jpeg';

      const targetAspect = body.targetAspect === '9:20' ? '9:20' : '9:16';

      if (!ai) {
        res.json({
          focusX: 0.5,
          focusY: 0.45,
          zoom: 1,
          topColor: '#1e293b',
          bottomColor: '#0f172a',
          note: 'Encuadre automático local aplicado.',
          source: 'local',
        } satisfies SmartCropResponse);
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Eres un experto en composición fotográfica para fondos de pantalla móviles Android. Analiza la imagen y devuelve únicamente JSON válido.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: body.imageBase64,
          },
          {
            type: 'text',
            text: `Analiza el sujeto principal y la composición para un fondo vertical ${targetAspect}. Devuelve:
- focusX: centro horizontal ideal del sujeto entre 0.1 y 0.9
- focusY: centro vertical ideal entre 0.1 y 0.9 (dejando un poco de aire arriba para el reloj de bloqueo)
- zoom: aumento recomendado entre 1.0 y 1.6
- topColor: color hex dominante en el borde superior para extender el cielo o techo
- bottomColor: color hex dominante en el borde inferior para extender el suelo o primer plano
- note: explicación breve en español (máximo 10 palabras).`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              focusX: {type: 'number'},
              focusY: {type: 'number'},
              zoom: {type: 'number'},
              topColor: {type: 'string'},
              bottomColor: {type: 'string'},
              note: {type: 'string'},
            },
            required: ['focusX', 'focusY', 'zoom', 'topColor', 'bottomColor', 'note'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw new Error('Respuesta vacía del analizador');
      }

      const parsed = JSON.parse(raw) as Partial<SmartCropResponse>;
      const result: SmartCropResponse = {
        focusX: clamp(Number(parsed.focusX ?? 0.5), 0.1, 0.9),
        focusY: clamp(Number(parsed.focusY ?? 0.45), 0.1, 0.9),
        zoom: clamp(Number(parsed.zoom ?? 1.0), 1.0, 1.8),
        topColor: /^#[0-9a-fA-F]{6}$/.test(parsed.topColor ?? '')
          ? (parsed.topColor as string)
          : '#1e293b',
        bottomColor: /^#[0-9a-fA-F]{6}$/.test(parsed.bottomColor ?? '')
          ? (parsed.bottomColor as string)
          : '#0f172a',
        note: typeof parsed.note === 'string' && parsed.note.trim() ? parsed.note.trim() : 'Sujeto centrado para pantalla móvil.',
        source: 'gemini',
      };

      res.json(result);
    } catch (error) {
      console.warn('Smart crop fallback:', error instanceof Error ? error.message : error);
      res.json({
        focusX: 0.5,
        focusY: 0.45,
        zoom: 1,
        topColor: '#1e293b',
        bottomColor: '#0f172a',
        note: 'Encuadre automático local aplicado.',
        source: 'local',
      } satisfies SmartCropResponse);
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
