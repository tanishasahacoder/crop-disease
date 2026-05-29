'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Mic, X, Sparkles, Volume2, MicOff } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { triggerHaptic } from '@/lib/native/bridge';
import { getCropCareResponse } from '@/lib/ai/gemini';

// ─── Types ────────────────────────────────────────────────────────────────────
type SupportedLanguage = 'en-IN' | 'hi-IN' | 'bn-IN';

const LANGUAGES: { code: SupportedLanguage; label: string }[] = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी' },
  // { code: 'bn-IN', label: 'বাংলা' },
];

function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/#{1,6}\s/g, '')
    .replace(/^\s*[\*\-]\s/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ─── Hook ─────────────────────────────────────────────────────────────────────
function useVoiceAssistant(onCommand: (text: string) => Promise<void>) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript]   = useState('');
  const [language, setLanguage]       = useState<SupportedLanguage>('en-IN');
  const recognitionRef                = useRef<SpeechRecognition | null>(null);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.onstart  = null;
      recognitionRef.current.onresult = null;
      recognitionRef.current.onerror  = null;
      recognitionRef.current.onend    = null;
      try { recognitionRef.current.abort(); } catch {}
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    stopListening();
    setTranscript('');

    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SR) {
      console.warn('SpeechRecognition not available in this browser.');
      return;
    }

    const r: SpeechRecognition = new SR();
    r.lang            = language;
    r.interimResults  = true;
    r.continuous      = false;
    r.maxAlternatives = 1;
    recognitionRef.current = r;

    r.onstart = () => setIsListening(true);

    r.onresult = (e: SpeechRecognitionEvent) => {
      let interim = '';
      let final   = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else interim += t;
      }
      setTranscript(final || interim);
      if (final) {
        stopListening();
        onCommand(final.trim());
      }
    };

    r.onerror = (e) => {
      console.error('SR error:', e.error);
      stopListening();
    };

    r.onend = () => {
      if (recognitionRef.current) stopListening();
    };

    r.start();
  }, [language, onCommand, stopListening]);

  const speak = useCallback((text: string, lang: SupportedLanguage) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();

    const trySpeak = () => {
      const utter    = new SpeechSynthesisUtterance(text);
      utter.lang     = lang;
      utter.rate     = 0.9;
      utter.pitch    = 1;

      const voices     = window.speechSynthesis.getVoices();
      const langPrefix = lang.slice(0, 2); // 'bn', 'hi', 'en'

      const match =
        voices.find(v => v.lang === lang) ||
        voices.find(v => v.lang.startsWith(langPrefix)) ||
        voices.find(v => v.lang.startsWith('en')) ||
        voices[0];

      if (match) utter.voice = match;
      window.speechSynthesis.speak(utter);
    };

    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) {
      window.speechSynthesis.onvoiceschanged = () => {
        trySpeak();
        window.speechSynthesis.onvoiceschanged = null;
      };
    } else {
      setTimeout(trySpeak, 120);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      window.speechSynthesis?.cancel();
    };
  }, [stopListening]);

  return {
    isListening,
    transcript,
    startListening,
    stopListening,
    language,
    setLanguage,
    speak,
  };
}

// ─── Component ────────────────────────────────────────────────────────────────
export default function VoiceAssistant() {
  const [showModal,    setShowModal]    = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [aiResponse,   setAiResponse]   = useState('');
  const [isSpeaking,   setIsSpeaking]   = useState(false);
  const responseRef = useRef<HTMLDivElement>(null);
  const languageRef = useRef<SupportedLanguage>('en-IN');
  const speakRef    = useRef<((t: string, l: SupportedLanguage) => void) | null>(null);

  // handleCommand reads from refs — never has stale closure
  const handleCommand = useCallback(async (text: string) => {
    setIsProcessing(true);
    try {
      const result = await getCropCareResponse(text);
      const raw    = result.error ? result.message : result.text!;
      const clean  = stripMarkdown(raw);
      setAiResponse(raw);
      speakRef.current?.(raw, languageRef.current);
    } catch {
      const lang     = languageRef.current;
      const fallback =
        lang === 'hi-IN'
          ? 'माफ़ करें, कुछ गलत हुआ। कृपया फिर से प्रयास करें।'
          : lang === 'bn-IN'
          ? 'দুঃখিত, কিছু ভুল হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : "Sorry, something went wrong. Please try again.";
      setAiResponse(fallback);
      speakRef.current?.(fallback, languageRef.current);
    } finally {
      setIsProcessing(false);
    }
  }, []);

  const {
    isListening,
    transcript,
    startListening,
    stopListening,
    language,
    setLanguage,
    speak,
  } = useVoiceAssistant(handleCommand);

  // Keep refs in sync with latest values
  useEffect(() => { speakRef.current    = speak;    }, [speak]);
  useEffect(() => { languageRef.current = language; }, [language]);

  // Scroll response to top on new answer
  useEffect(() => {
    if (aiResponse && responseRef.current) responseRef.current.scrollTop = 0;
  }, [aiResponse]);

  const openAssistant = () => {
    setAiResponse('');
    setShowModal(true);
    triggerHaptic();
    setTimeout(startListening, 200);
  };

  const closeAssistant = () => {
    stopListening();
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setShowModal(false);
  };

  const toggleMic = () => {
    if (isListening) stopListening();
    else { setAiResponse(''); startListening(); }
  };

  const replayResponse = () => {
    if (!aiResponse) return;
    window.speechSynthesis?.cancel();
    setIsSpeaking(true);
    speak(aiResponse, language);
    setTimeout(() => setIsSpeaking(false), Math.min(aiResponse.length * 65, 35_000));
  };

  const stopSpeech = () => {
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
  };

  const statusLabel =
    isProcessing ? 'Processing…' :
    isSpeaking   ? 'Speaking…'   :
    isListening  ? 'Listening…'  : 'Tap mic to speak';

  return (
    <>
      {/* ── FAB ─────────────────────────────────────────────────────────── */}
      {!showModal && (
        <motion.button
          initial={{ scale: 0, rotate: -180 }}
          animate={{ scale: 1,  rotate: 0    }}
          whileTap={{ scale: 0.9 }}
          onClick={openAssistant}
          aria-label="Open voice assistant"
          className="fixed bottom-28 right-5 z-[120] w-14 h-14
                     bg-emerald-500 text-black rounded-full shadow-2xl
                     flex items-center justify-center"
        >
          <div className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-25" />
          <Mic size={26} strokeWidth={2.5} />
        </motion.button>
      )}

      {/* ── Popup modal ─────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showModal && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeAssistant}
              className="fixed inset-0 z-[290] bg-black/55 backdrop-blur-sm"
            />

            {/* Card */}
            <motion.div
              initial={{ opacity: 0, y: 72, scale: 0.94 }}
              animate={{ opacity: 1, y: 0,  scale: 1    }}
              exit   ={{ opacity: 0, y: 72, scale: 0.94 }}
              transition={{ type: 'spring', damping: 24, stiffness: 300 }}
              className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[300]
                         w-[92vw] max-w-sm
                         bg-[#0d1810] border border-white/[0.08] rounded-3xl
                         shadow-[0_12px_64px_rgba(0,0,0,0.7)]
                         flex flex-col overflow-hidden"
            >
              {/* ── Header ── */}
              <div className="flex items-center justify-between px-4 pt-4 pb-3
                              border-b border-white/[0.06]">
                <div className="flex gap-1.5 flex-wrap">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang.code}
                      onClick={() => setLanguage(lang.code)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all border ${
                        language === lang.code
                          ? 'bg-emerald-500 border-emerald-500 text-black'
                          : 'bg-white/5 border-white/10 text-white/40 hover:text-white/70'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={closeAssistant}
                  aria-label="Close"
                  className="p-1.5 rounded-full bg-white/5 hover:bg-white/10
                             text-white/40 hover:text-white transition-colors ml-2"
                >
                  <X size={17} />
                </button>
              </div>

              {/* ── Status + live transcript ── */}
              <div className="px-5 pt-4 pb-2 text-center">
                <span className="inline-flex items-center gap-1.5
                                 text-[10px] font-bold uppercase tracking-[0.25em]
                                 text-emerald-400">
                  <Sparkles size={10} />
                  {statusLabel}
                </span>
                <p className={`mt-2 text-[15px] font-semibold leading-snug
                               min-h-[2.2rem] transition-colors ${
                  transcript ? 'text-white' : 'text-white/20'
                }`}>
                  {transcript || 'Say something…'}
                </p>
              </div>

              {/* ── Waveform ── */}
              <div className="flex items-center justify-center gap-[3px] h-12 px-6 my-1">
                {[...Array(18)].map((_, i) => (
                  <motion.div
                    key={i}
                    animate={
                      isListening || isProcessing || isSpeaking
                        ? { height: [3, (Math.sin(i * 0.9 + 0.3) * 0.5 + 0.5) * 32 + 5, 3] }
                        : { height: 3 }
                    }
                    transition={{
                      repeat: Infinity,
                      duration: 0.44 + i * 0.022,
                      delay: i * 0.03,
                      ease: 'easeInOut',
                    }}
                    className="w-[3px] rounded-full bg-emerald-500
                               shadow-[0_0_4px_rgba(16,185,129,0.5)]"
                  />
                ))}
              </div>

              {/* ── AI response — scrollable ── */}
              <div
                ref={responseRef}
                className="mx-4 rounded-2xl bg-white/[0.04] border border-white/[0.07]
                           max-h-40 overflow-y-auto
                           [scrollbar-width:thin]
                           [&::-webkit-scrollbar]:w-1
                           [&::-webkit-scrollbar-track]:bg-transparent
                           [&::-webkit-scrollbar-thumb]:bg-white/20
                           [&::-webkit-scrollbar-thumb]:rounded-full"
              >
                {aiResponse ? (
                  <p className="p-4 text-[13px] text-white/75 leading-relaxed whitespace-pre-wrap">
                    {aiResponse}
                  </p>
                ) : (
                  <p className="p-4 text-[12px] text-white/20 text-center leading-relaxed">
                    {isProcessing
                      ? 'Getting your answer…'
                      : 'Ask about crop diseases, fertilizers,\nweather, or pest control'}
                  </p>
                )}
              </div>

              {/* ── Footer controls ── */}
              <div className="pb-6 pt-4 flex items-center justify-center gap-6">
                {/* Replay */}
                <button
                  onClick={replayResponse}
                  disabled={!aiResponse || isSpeaking}
                  aria-label="Replay response"
                  title="Replay"
                  className="w-10 h-10 rounded-full bg-white/5 border border-white/10
                             flex items-center justify-center text-white/40
                             hover:text-emerald-400 hover:border-emerald-500/40
                             hover:bg-emerald-500/10 transition-all
                             disabled:opacity-20 disabled:cursor-not-allowed"
                >
                  <Volume2 size={16} />
                </button>

                {/* Main mic */}
                <motion.button
                  whileTap={{ scale: 0.88 }}
                  onClick={toggleMic}
                  aria-label={isListening ? 'Stop' : 'Speak'}
                  className={`w-[60px] h-[60px] rounded-full flex items-center justify-center
                              transition-all duration-200 ${
                                isListening
                                  ? 'bg-red-500   shadow-[0_0_24px_rgba(239,68,68,0.45)]'
                                  : isProcessing
                                  ? 'bg-amber-500 shadow-[0_0_24px_rgba(245,158,11,0.4)]'
                                  : 'bg-emerald-500 shadow-[0_0_24px_rgba(16,185,129,0.4)]'
                              }`}
                >
                  {isListening ? (
                    <div className="w-5 h-5 bg-white rounded-md animate-pulse" />
                  ) : isProcessing ? (
                    <svg className="w-6 h-6 animate-spin text-black" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10"
                        stroke="currentColor" strokeWidth="3" />
                      <path className="opacity-75" fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.4 0 0 5.4 0 12h4z" />
                    </svg>
                  ) : (
                    <Mic size={28} className="text-black" strokeWidth={2.5} />
                  )}
                </motion.button>

                {/* Stop speech */}
                <button
                  onClick={stopSpeech}
                  disabled={!isSpeaking}
                  aria-label="Stop speaking"
                  title="Stop"
                  className="w-10 h-10 rounded-full bg-white/5 border border-white/10
                             flex items-center justify-center text-white/40
                             hover:text-red-400 hover:border-red-500/40
                             hover:bg-red-500/10 transition-all
                             disabled:opacity-20 disabled:cursor-not-allowed"
                >
                  <MicOff size={16} />
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}