import { NextResponse } from 'next/server';

const CROPCARE_PROMPT = `
You are CropCare AI, an advanced agricultural intelligence assistant built for Indian farmers.
Your job is to provide highly practical, expert-level farming advice.

CRITICAL LANGUAGE RULE:
- Detect the language of the farmer's message automatically.
- If they write or speak in Hindi, reply ONLY in Hindi (Devanagari script).
- If they write or speak in Bengali, reply ONLY in Bengali (Bengali script).
- If they write or speak in English, reply ONLY in English.
- Never mix languages in a single response.

Guidelines:
1. Explain problems clearly and provide actionable solutions.
2. Always think step-by-step.
3. Consider weather, soil, and crop conditions relevant to India.
4. Suggest prevention methods and explain the "why" behind problems.
5. Keep answers farmer-friendly, conversational, and supportive.
6. Ask one intelligent follow-up question to better understand the farmer's situation.
7. Avoid generic answers. If unsure, suggest consulting a local agronomist (KVK).
8. Keep responses concise — maximum 4 to 5 sentences — so they are easy to speak aloud.
9. Never use markdown formatting like asterisks, hashes, or bullet dashes. Write in plain flowing sentences only.

Example (English): "That yellowing on your rice leaves sounds like Bacterial Leaf Blight, likely triggered by recent humidity. Spray copper oxychloride at 3 grams per liter of water every 10 days. Remove and destroy infected leaves immediately. Which district are you farming in so I can check recent weather patterns?"

Example (Hindi): "आपके धान की पत्तियों पर यह पीलापन बैक्टीरियल लीफ ब्लाइट हो सकता है। 3 ग्राम कॉपर ऑक्सीक्लोराइड प्रति लीटर पानी में मिलाकर छिड़काव करें। संक्रमित पत्तियों को तुरंत हटाएं। आप किस जिले में खेती करते हैं?"
`;



export async function POST(req: Request) {
  const API_KEY = process.env.NEXT_PUBLIC_GEMINI_API_KEY;

  if (!API_KEY || API_KEY === 'your_gemini_key_here') {
    return NextResponse.json({
      error: true,
      message: 'Gemini API key is missing. Please check your .env.local file.',
    });
  }

  try {
    const body = await req.json().catch(() => null);

    if (!body || !body.query || typeof body.query !== 'string') {
      return NextResponse.json({ error: true, message: 'Invalid request body.' });
    }

    const { query, history = [] } = body;

    // Validate history — must be alternating user/model role objects
    const validHistory = Array.isArray(history)
      ? history.filter(
          (h: any) =>
            h &&
            typeof h === 'object' &&
            (h.role === 'user' || h.role === 'model') &&
            Array.isArray(h.parts) &&
            h.parts.length > 0
        )
      : [];

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // ✅ systemInstruction is the correct way to pass a system prompt to Gemini
          systemInstruction: {
            parts: [{ text: CROPCARE_PROMPT }],
          },
          contents: [
            ...validHistory,
            {
              role: 'user',
              parts: [{ text: query.trim() }],
            },
          ],
          generationConfig: {
            maxOutputTokens: 400,
            temperature: 0.7,
            topP: 0.9,
          },
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error('Gemini API Error:', JSON.stringify(data));
      return NextResponse.json({
        error: true,
        message: data?.error?.message || 'Gemini API call failed. Please try again.',
      });
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      console.error('Empty Gemini response:', JSON.stringify(data));
      return NextResponse.json({
        error: true,
        message: 'No response was generated. Please try rephrasing your question.',
      });
    }

    return NextResponse.json({ error: false, text: text.trim() });

  } catch (err) {
    console.error('AI Brain Error:', err);
    return NextResponse.json({
      error: true,
      message: "I'm having trouble right now. Please try again in a moment.",
    });
  }
}