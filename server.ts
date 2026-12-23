import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  formatApiError,
  handleAddGlossaryTerm,
  handleAnalyze,
  handleDeleteGlossaryTerm,
  handleDeleteRecording,
  handleFetchPrivateAudio,
  handleGetRecordingById,
  handleHealth,
  handleListGlossary,
  handleListRecordings,
  handlePatchRecording,
  handleTranscribe,
  handleUploadAudio,
  handleUpsertRecording,
} from './lib/apiHandlers.js';
import {
  formatFocusError,
  handleDeleteFocusTask,
  handleGetFocusNote,
  handleListFocusTasks,
  handleUpsertFocusNote,
  handleUpsertFocusTask,
} from './lib/focusHandlers.js';
import {
  formatNotesError,
  handleDeleteNote,
  handleListNotes,
  handleUpsertNote,
} from './lib/notesHandlers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      const data = await handleHealth();
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.get('/api/recordings', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const data = await handleListRecordings(q);
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/recordings', async (req, res) => {
    try {
      const data = await handleUpsertRecording(req.body);
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.get('/api/recordings/:id', async (req, res) => {
    try {
      const data = await handleGetRecordingById(req.params.id);
      if (!data.localOnly && !data.recording) {
        res.status(404).json({ ok: false, error: 'Rekaman tidak ditemukan.' });
        return;
      }
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.patch('/api/recordings/:id', async (req, res) => {
    try {
      const data = await handlePatchRecording(req.params.id, req.body);
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.delete('/api/recordings/:id', async (req, res) => {
    try {
      const data = await handleDeleteRecording(req.params.id);
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.get('/api/audio/upload', async (req, res) => {
    try {
      const recordingId = typeof req.query.recordingId === 'string' ? req.query.recordingId : undefined;
      const url = typeof req.query.url === 'string' ? req.query.url : undefined;
      const { buffer, contentType } = await handleFetchPrivateAudio({ recordingId, url });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.status(200).send(buffer);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/audio/upload', async (req, res) => {
    try {
      const { recordingId, filename, mimeType, base64 } = req.body || {};
      if (!recordingId || !base64) {
        res.status(400).json({ ok: false, error: 'Data audio unggahan tidak lengkap.' });
        return;
      }
      const buffer = Buffer.from(base64, 'base64');
      const data = await handleUploadAudio({ recordingId, filename, mimeType, buffer });
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      const data = await handleTranscribe(req.body || {});
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const data = await handleAnalyze(req.body || {});
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.get('/api/glossary', async (_req, res) => {
    try {
      const data = await handleListGlossary();
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/glossary', async (req, res) => {
    try {
      const data = await handleAddGlossaryTerm(req.body);
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  app.delete('/api/glossary', async (req, res) => {
    try {
      const id = typeof req.query.id === 'string' ? req.query.id : req.body?.id;
      if (!id) {
        res.status(400).json({ ok: false, error: 'ID istilah wajib diisi.' });
        return;
      }
      const data = await handleDeleteGlossaryTerm(id);
      res.json(data);
    } catch (err) {
      const { status, body } = formatApiError(err);
      res.status(status).json(body);
    }
  });

  // --- Fokus Harian (Fase 1) routes ---
  app.get('/api/focus/tasks', async (_req, res) => {
    try {
      const data = await handleListFocusTasks();
      res.json(data);
    } catch (err) {
      const { status, body } = formatFocusError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/focus/tasks', async (req, res) => {
    try {
      const data = await handleUpsertFocusTask(req.body || {});
      res.json(data);
    } catch (err) {
      const { status, body } = formatFocusError(err);
      res.status(status).json(body);
    }
  });

  app.delete('/api/focus/tasks', async (req, res) => {
    try {
      const id = typeof req.query.id === 'string' ? req.query.id : req.body?.id;
      const data = await handleDeleteFocusTask(id);
      res.json(data);
    } catch (err) {
      const { status, body } = formatFocusError(err);
      res.status(status).json(body);
    }
  });

  app.get('/api/focus/notes', async (req, res) => {
    try {
      const dateKey = typeof req.query.date === 'string' ? req.query.date : undefined;
      const data = await handleGetFocusNote(dateKey);
      res.json(data);
    } catch (err) {
      const { status, body } = formatFocusError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/focus/notes', async (req, res) => {
    try {
      const data = await handleUpsertFocusNote(req.body || {});
      res.json(data);
    } catch (err) {
      const { status, body } = formatFocusError(err);
      res.status(status).json(body);
    }
  });

  // --- Catatan Mandiri routes ---
  app.get('/api/notes', async (_req, res) => {
    try {
      const data = await handleListNotes();
      res.json(data);
    } catch (err) {
      const { status, body } = formatNotesError(err);
      res.status(status).json(body);
    }
  });

  app.post('/api/notes', async (req, res) => {
    try {
      const data = await handleUpsertNote(req.body || {});
      res.json(data);
    } catch (err) {
      const { status, body } = formatNotesError(err);
      res.status(status).json(body);
    }
  });

  app.delete('/api/notes', async (req, res) => {
    try {
      const id = typeof req.query.id === 'string' ? req.query.id : req.body?.id;
      const data = await handleDeleteNote(id);
      res.json(data);
    } catch (err) {
      const { status, body } = formatNotesError(err);
      res.status(status).json(body);
    }
  });

  const httpServer = http.createServer(app);
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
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
        res.status(404).send('Build not found.');
      }
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[Briefin] Server berjalan di http://0.0.0.0:${port}`);
  });
}

startServer();
