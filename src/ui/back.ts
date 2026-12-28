import { App as Phone } from '@capacitor/app';
import { useEffect, useRef } from 'react';

type Handler = () => void;
const stack: { current: Handler }[] = [];

/** While shown, a screen or panel takes the phone's Back gesture. The most recently opened one wins. */
export function useBack(onBack: Handler) {
  const handler = useRef(onBack);
  handler.current = onBack;
  useEffect(() => {
    stack.push(handler);
    return () => {
      stack.splice(stack.indexOf(handler), 1);
    };
  }, []);
}

void Phone.addListener('backButton', () => {
  const top = stack.at(-1);
  if (top) top.current();
  else void Phone.minimizeApp();
});
