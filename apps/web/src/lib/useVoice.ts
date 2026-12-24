"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

type RecognitionConstructor = new () => Recognition;

export type VoiceLanguage = "en-IN" | "hi-IN";

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings.",
  "no-speech": "Didn't hear anything. Tap the mic and try again.",
  network: "Voice input needs an internet connection."
};

function getRecognition(): RecognitionConstructor | undefined {
  const scope = window as unknown as Record<string, RecognitionConstructor | undefined>;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export function useVoice(
  onTranscript: (text: string, isFinal: boolean) => void,
  onError: (message: string) => void
) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => {
    setSupported(getRecognition() !== undefined);
    return () => {
      recognition.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const stop = useCallback((): void => recognition.current?.abort(), []);

  const listen = (lang: VoiceLanguage): void => {
    const Recognizer = getRecognition();
    if (!Recognizer) {
      return;
    }
    window.speechSynthesis?.cancel();
    const session = new Recognizer();
    session.lang = lang;
    session.interimResults = true;
    session.onresult = ({ results }) => {
      const parts = Array.from(results);
      const text = parts.map((result) => result[0]?.transcript ?? "").join("");
      onTranscript(text, parts.at(-1)?.isFinal ?? false);
    };
    session.onerror = ({ error }) => {
      if (error !== "aborted") {
        onError(ERRORS[error] ?? "Voice input stopped working. Type your message instead.");
      }
    };
    session.onend = () => setListening(false);
    recognition.current = session;
    session.start();
    setListening(true);
  };

  const speak = useCallback((text: string, lang: VoiceLanguage): void => {
    if (!window.speechSynthesis) {
      return;
    }
    const utterance = new SpeechSynthesisUtterance(
      text.replace(/[*_#]/g, "").replace(/₹\s?([\d,]+)/g, "$1 rupees")
    );
    utterance.lang = lang;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, []);

  return { supported, listening, listen, stop, speak };
}
