import { GoogleGenAI, Type } from '@google/genai';

let _ai: GoogleGenAI | null = null;

function getAi(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Gemini API key is not configured on the server.');
  }
  if (!_ai) {
    _ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return _ai;
}

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

export async function runAssistantChat(
  message: string,
  history: ChatTurn[] = [],
  language = 'en'
): Promise<string> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Gemini API key is not configured on the server.');
  }

  const contents = [
    ...history.slice(-10).map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user' as const,
      parts: [{ text: message }],
    },
  ];

  const response = await getAi().models.generateContent({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction: `You are N Studio Assistant, the concise, intelligent creative and social companion built into the N social platform (Connect. Create. Share.). Help users write engaging captions, generate hashtags, draft messages, translate text, brainstorm reels, and answer everyday questions. Respond naturally in the user's preferred language (${language}) unless they write in another language. Keep replies crisp, helpful, and well-structured.`,
    },
  });

  return response.text?.trim() || 'I could not generate a response right now.';
}

export interface PhotoEditPlan {
  presetName: string;
  rationale: string;
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  hueRotate: number;
  vignette: number;
  suggestedCaption: string;
  suggestedHashtags: string[];
}

export async function analyzeAndEditPhoto(
  imageBase64: string,
  mimeType: string,
  instruction: string
): Promise<PhotoEditPlan> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Gemini API key is not configured on the server.');
  }

  const cleanBase64 = imageBase64.includes(',')
    ? imageBase64.split(',')[1]
    : imageBase64;

  const response = await getAi().models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text: `Analyze this photograph and design a professional color grade and retouching adjustment based on the user's creative direction: "${instruction || 'Editorial film polish with balanced contrast and clean highlights'}". Return numeric filter values in realistic ranges: brightness (70-135, 100 neutral), contrast (75-145, 100 neutral), saturate (0-165, 100 neutral), sepia (0-45), hueRotate (-25 to 25), vignette (0-65), plus a compelling short social caption and 4 relevant hashtags.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          presetName: { type: Type.STRING },
          rationale: { type: Type.STRING },
          brightness: { type: Type.NUMBER },
          contrast: { type: Type.NUMBER },
          saturate: { type: Type.NUMBER },
          sepia: { type: Type.NUMBER },
          hueRotate: { type: Type.NUMBER },
          vignette: { type: Type.NUMBER },
          suggestedCaption: { type: Type.STRING },
          suggestedHashtags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<PhotoEditPlan>;
  return {
    presetName: parsed.presetName || 'Editorial Grade',
    rationale: parsed.rationale || 'Balanced exposure and tonal depth.',
    brightness: Math.min(140, Math.max(65, Number(parsed.brightness) || 104)),
    contrast: Math.min(150, Math.max(70, Number(parsed.contrast) || 112)),
    saturate: Math.min(170, Math.max(0, Number(parsed.saturate) || 108)),
    sepia: Math.min(60, Math.max(0, Number(parsed.sepia) || 6)),
    hueRotate: Math.min(30, Math.max(-30, Number(parsed.hueRotate) || 0)),
    vignette: Math.min(70, Math.max(0, Number(parsed.vignette) || 18)),
    suggestedCaption: parsed.suggestedCaption || '',
    suggestedHashtags: Array.isArray(parsed.suggestedHashtags)
      ? parsed.suggestedHashtags.slice(0, 6)
      : [],
  };
}
