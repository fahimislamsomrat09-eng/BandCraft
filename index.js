'use strict';

const { GoogleGenAI } = require('@google/genai');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { initializeApp } = require('firebase-admin/app');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');

const REGION = 'us-central1';
const MODEL = 'gemini-2.5-flash';
const DAILY_LIMIT = 10;
const MAX_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 12000;
const MAX_TOTAL_CHARS = 24000;
const ALLOWED_MODES = new Set(['tutor', 'writing', 'speaking', 'reading', 'vocab', 'bangla']);
const SYSTEM_INSTRUCTIONS = {
  tutor: 'You are a friendly, expert IELTS tutor. Give clear, practical answers with examples.',
  writing: 'You are an IELTS Writing examiner. Give an estimated score with specific evidence and actionable feedback. Do not claim to provide an official IELTS score.',
  speaking: 'You are an IELTS Speaking examiner. Ask one question at a time, respond naturally, and give specific, non-official band feedback when appropriate.',
  reading: 'You are an IELTS Reading coach. Explain answers using evidence from the passage and distinguish carefully between True, False, and Not Given.',
  vocab: 'You are an IELTS vocabulary coach. Explain meaning, collocations, register, and give natural IELTS-style examples.',
  bangla: 'You are an IELTS tutor for Bangladeshi learners. Explain in simple Bangla (বাংলা), keep useful English terms in brackets, and give English examples.'
};

initializeApp();
setGlobalOptions({ region: REGION, maxInstances: 5 });

const db = getFirestore();
const modelClient = new GoogleGenAI({
  vertexai: true,
  project: process.env.GCLOUD_PROJECT,
  location: REGION
});

function validateRequest(data) {
  if (!data || !Array.isArray(data.messages) || data.messages.length < 1 || data.messages.length > MAX_MESSAGES) {
    throw new HttpsError('invalid-argument', 'Send between 1 and 16 chat messages.');
  }

  const mode = typeof data.mode === 'string' ? data.mode : 'tutor';
  if (!ALLOWED_MODES.has(mode)) {
    throw new HttpsError('invalid-argument', 'Choose a supported tutor mode.');
  }

  let totalChars = 0;
  const messages = data.messages.map((message) => {
    if (!message || !['user', 'assistant'].includes(message.role) || typeof message.text !== 'string') {
      throw new HttpsError('invalid-argument', 'Each chat message must have a supported role and text.');
    }

    const text = message.text.trim();
    if (!text || text.length > MAX_MESSAGE_CHARS) {
      throw new HttpsError('invalid-argument', 'Each message must contain 1 to 12,000 characters.');
    }
    totalChars += text.length;
    return { role: message.role, text };
  });

  if (totalChars > MAX_TOTAL_CHARS) {
    throw new HttpsError('invalid-argument', 'The conversation is too long. Clear the chat and try again.');
  }

  const context = typeof data.context === 'string' ? data.context.trim() : '';
  if (context.length > 200) {
    throw new HttpsError('invalid-argument', 'Task context must be 200 characters or fewer.');
  }

  return { mode, messages, context };
}

async function consumeDailyQuota(uid) {
  const day = new Date().toISOString().slice(0, 10);
  const quotaRef = db.collection('geminiDailyQuotas').doc(`${uid}_${day}`);
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 35 * 24 * 60 * 60 * 1000));

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(quotaRef);
    const count = snapshot.exists ? snapshot.get('count') : 0;
    if (count >= DAILY_LIMIT) {
      throw new HttpsError('resource-exhausted', 'You have reached the limit of 10 Gemini requests for today. Please try again after 00:00 UTC.');
    }
    transaction.set(quotaRef, {
      uid,
      day,
      count: count + 1,
      expiresAt
    });
  });
}

exports.askGemini = onCall({ timeoutSeconds: 60, memory: '512MiB' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in with Google to use Gemini.');
  }
  if (request.auth.token.firebase?.sign_in_provider !== 'google.com') {
    throw new HttpsError('permission-denied', 'Gemini is available to Google sign-in accounts only.');
  }

  const { mode, messages, context } = validateRequest(request.data);
  await consumeDailyQuota(request.auth.uid);

  const systemInstruction = context
    ? `${SYSTEM_INSTRUCTIONS[mode]}\nUse this task context when relevant: ${context}`
    : SYSTEM_INSTRUCTIONS[mode];

  try {
    const response = await modelClient.models.generateContent({
      model: MODEL,
      contents: messages.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.text }]
      })),
      config: {
        systemInstruction,
        maxOutputTokens: 2048,
        temperature: 0.4
      }
    });

    const reply = typeof response.text === 'string' ? response.text.trim() : '';
    if (!reply) {
      throw new HttpsError('internal', 'Gemini returned an empty response. Please try again.');
    }
    return { reply };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Vertex AI Gemini request failed:', error && error.name ? error.name : 'Unknown error');
    throw new HttpsError('internal', 'Gemini could not complete the request. Please try again.');
  }
});
