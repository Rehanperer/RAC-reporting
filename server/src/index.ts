import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import type { ReportData } from '../../shared/types.js';
import type { AiChatHistoryMessage, AiWorkspaceSnapshot, WritingStyleId } from '../../shared/aiTypes.js';
import { runGroqAssistant } from '../../api/_lib/groq.js';
import { getTemplateMetadata } from './docx/templateParser.js';
import { generateFilledDocx } from './docx/docxFiller.js';
import { validateDocxBuffer } from './docx/docxValidator.js';
import { processUploadedImage } from './services/imageProcessor.js';
import { renderDocxPreview } from './services/previewRenderer.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);

// Load local .env if present (never overrides existing environment variables)
for (const envCandidate of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../.env'),
]) {
  if (fs.existsSync(envCandidate)) {
    const lines = fs.readFileSync(envCandidate, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
    break;
  }
}

app.use(cors());
app.use(express.json({ limit: '100mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 35 * 1024 * 1024 },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/session', (_req, res) => {
  res.json({ mode: 'local', authenticated: true });
});

app.get('/api/template/metadata', async (_req, res) => {
  try {
    const metadata = await getTemplateMetadata();
    res.json(metadata);
  } catch (err) {
    console.error('Failed to read template metadata:', err);
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/export/docx', async (req, res) => {
  try {
    const report = req.body as ReportData;
    if (!report || typeof report !== 'object') {
      res.status(400).json({ error: 'Invalid report payload.' });
      return;
    }

    const buffer = await generateFilledDocx(report);
    const validation = await validateDocxBuffer(buffer);
    if (!validation.valid) {
      console.error('Generated DOCX failed validation:', validation.errors);
      res.status(500).json({
        error: 'Generated DOCX failed OOXML validation.',
        details: validation.errors,
      });
      return;
    }

    const safeName = (report.projectName || report.title || 'Project_Report')
      .replace(/[^a-zA-Z0-9_\- ]+/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'Project_Report';

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.docx"`);
    res.send(buffer);
  } catch (err) {
    console.error('DOCX export failed:', err);
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/preview/render', async (req, res) => {
  try {
    const report = req.body as ReportData;
    if (!report || typeof report !== 'object') {
      res.status(400).json({ error: 'Invalid report payload.' });
      return;
    }

    const buffer = await generateFilledDocx(report);
    const result = await renderDocxPreview(buffer);
    res.json(result);
  } catch (err) {
    console.error('Preview render failed:', err);
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/images/process', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No image file provided.' });
      return;
    }
    const preserveTransparency = req.body?.preserveTransparency === 'true';
    const processed = await processUploadedImage(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      { preserveTransparency }
    );
    res.json(processed);
  } catch (err) {
    console.error('Image processing failed:', err);
    res.status(500).json({ error: `Could not process image: ${(err as Error).message}` });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const body = req.body as {
      messages?: AiChatHistoryMessage[];
      snapshot?: AiWorkspaceSnapshot;
      writingStyle?: WritingStyleId;
      allowTools?: boolean;
    };
    if (!Array.isArray(body?.messages) || body.messages.length === 0 || !body.snapshot) {
      res.status(400).json({ error: 'Missing chat messages or workspace snapshot.' });
      return;
    }
    const result = await runGroqAssistant({
      messages: body.messages,
      snapshot: body.snapshot,
      writingStyle: body.writingStyle || 'district_citation',
      allowTools: body.allowTools !== false,
    });
    res.json(result);
  } catch (err) {
    console.error('AI chat failed:', (err as Error).message);
    res.status(500).json({ error: (err as Error).message || 'AI assistant failed to respond.' });
  }
});

// Serve built client in production if present (supports running from repo root or server/)
const clientDistCandidates = [
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(process.cwd(), '../client/dist'),
];
const clientDist = clientDistCandidates.find((p) => fs.existsSync(p));
if (clientDist) {
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      res.sendFile(path.join(clientDist, 'index.html'));
    } else {
      next();
    }
  });
}

app.listen(PORT, () => {
  console.log(`Project Report Server listening on http://localhost:${PORT}`);
});
