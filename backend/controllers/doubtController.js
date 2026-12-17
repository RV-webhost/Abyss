// src/controllers/doubtController.js
const { classify, messages } = require('../services/provider');
const DoubtSession = require('../models/doubtSessionModel');
const geminiService = require('../services/geminiService');
const groqService = require('../services/groqService'); 

// ==========================================
// UTILITY HELPERS 
// ==========================================

function extractVideoId(input) {
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
    const host = url.hostname.replace(/^(www|m|music)\./, '');
    if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return null;
    const id = host === 'youtu.be' ? url.pathname.split('/')[1]
      : url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|v|shorts|live|u\/\w)\/([^/]+)/)?.[1];
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

const fetchVideoTitle = async (url) => {
  if (!url || !url.includes("youtu")) return "Live Media Session";
  try {
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, { signal: AbortSignal.timeout(3000), redirect: 'error' });
    const data = await response.json();
    return typeof data.title === 'string' && data.title.trim() ? data.title.slice(0, 500) : 'Live Media Session';
  } catch (error) {
    return "Live Media Session";
  }
};

const getRecentContext = (text, maxWords = 2000) => {
  if (!text) return "";
  const words = text.split(/\s+/);
  if (words.length <= maxWords) return text;
  return words.slice(-maxWords).join(' ');
};

// ==========================================
// MAIN CONTROLLER ARCHITECTURE
// ==========================================

const doubtController = {
  
  getAllDoubts: async (req, res) => {
    try {
      const userId = req.user._id; 
      const sessions = await DoubtSession.find({ userId }).sort({ createdAt: -1 });
      res.status(200).json({ success: true, count: sessions.length, data: sessions });
    } catch (error) {
      res.status(500).json({ success: false, message: "Internal server error." });
    }
  },

  createDoubt: async (req, res) => {
    try {
      const { url, timestamp, query, threadId, contextText } = req.body || {};
      const userId = req.user._id; 

      const valid = (value, max) => typeof value === 'string' && value.length <= max;
      if (!valid(query, 8000) || !query.trim() || !valid(timestamp, 32) || !timestamp.trim() ||
          (threadId != null && (!valid(threadId, 24) || !/^[a-f0-9]{24}$/i.test(threadId))) ||
          (url != null && !valid(url, 2048)) || (contextText != null && !valid(contextText, 90000))) {
        return res.status(400).json({ success: false, message: 'Invalid chat details.' });
      }

      const safeContext = (contextText && contextText.trim() !== "") 
        ? contextText 
        : "No live audio detected at this specific moment.";

      let session;

      if (threadId) {
        session = await DoubtSession.findOne({ _id: threadId, userId });
        if (!session) return res.status(404).json({ success: false, message: 'Session not found.' });
      } else {
        const youtubeId = url && extractVideoId(url);
        const videoId = youtubeId || 'live_session_' + Date.now();
        const videoTitle = await fetchVideoTitle(youtubeId && 'https://www.youtube.com/watch?v=' + youtubeId);
        session = new DoubtSession({
          userId, videoTitle, videoId, url: url || "live-audio", timestamp,
          fullTranscript: [], isMediaProcessed: true, history: []
        });
      }

      session.timestamp = timestamp;
      session.contextText = safeContext;

      // Limit prompt size while keeping the full saved conversation.
      const history = [];
      let remaining = 12000;
      for (const message of session.history.slice(-16).reverse()) {
        if (!remaining) break;
        const text = message.text.slice(-remaining);
        history.unshift({ role: message.role, text });
        remaining -= text.length;
      }
      session.history.push({ role: "Student", text: query });

      const useGemini = safeContext.trim().split(/\s+/).length > 4000;
      const quiz = /quiz|test|mcq|questions/i.test(query);
      const prompt = JSON.stringify({
        video: session.videoTitle, timestamp, transcript: safeContext,
        history, question: query,
      });

      const disconnect = new AbortController();
      const signal = AbortSignal.any([disconnect.signal, AbortSignal.timeout(90000)]);
      res.on('close', () => disconnect.abort());
      res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
      const send = data => res.write('data: ' + JSON.stringify(data) + '\n\n');
      let answer = '';
      let stage = useGemini ? 'gemini' : 'groq';
      const append = text => {
        if (!text) return;
        answer += text;
        send({ text });
      };

      try {
        const stream = useGemini
          ? await geminiService.generateAnswerStream(prompt, signal)
          : await groqService.generateAnswerStream(prompt, false, signal);
        for await (const chunk of stream) {
          signal.throwIfAborted();
          append(useGemini ? chunk.text() : chunk.choices[0]?.delta?.content);
        }
        signal.throwIfAborted();
        if (!answer.trim()) throw new Error('Empty stream');

        if (quiz) {
          stage = 'quiz';
          const quizPrompt = JSON.stringify({
            transcript: getRecentContext(safeContext).slice(-16000),
            question: query,
            answer,
          });
          let raw = '';
          for await (const chunk of await groqService.generateAnswerStream(quizPrompt, true, signal)) {
            signal.throwIfAborted();
            raw += chunk.choices[0]?.delta?.content || '';
          }
          const questions = JSON.parse(raw);
          if (!Array.isArray(questions) || questions.length !== 2 ||
            !questions.every(q => typeof q?.question === 'string' &&
              Array.isArray(q.options) && q.options.length === 4 &&
              q.options.every(option => typeof option === 'string') &&
              Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4 &&
              typeof q.explanation === 'string')) throw new Error('Invalid quiz');
          append('\n\n[QUIZ: ' + JSON.stringify(questions) + ']');
        }

        signal.throwIfAborted();
        stage = 'save';
        session.history.push({ role: 'Abyss', text: answer });
        await session.save();
        if (!res.destroyed) send({ done: true, threadId: session._id, isFollowUp: !!threadId });
      } catch (error) {
        if (res.destroyed) return;
        const code = stage === 'save' ? 'SAVE_FAILED' : signal.aborted ? 'TIMEOUT' : classify(error);
        console.error({ requestId: req.id, stage, code, status: error?.status });
        send({ error: messages[code], code });
      } finally {
        res.end();
      }
    } catch {
      console.error({ requestId: req.id, stage: 'session' });
      if (!res.headersSent) res.status(500).json({ success: false, message: "Internal routing error." });
      else res.end();
    }
  },

  deleteDoubt: async (req, res) => {
    try {
      const userId = req.user._id; 
      if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid session ID.' });
      const session = await DoubtSession.findOneAndDelete({ _id: req.params.id, userId });
      if (!session) return res.status(404).json({ success: false, message: 'Session not found.' });
      res.status(200).json({ success: true, message: 'Session detached.' });
    } catch (error) {
      res.status(500).json({ success: false, message: "Internal server error." });
    }
  }
};

module.exports = doubtController;
