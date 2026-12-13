/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';
import { mountScorchClient } from '../client/src/main.js';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const cleanup = mountScorchClient(el);
    return () => {
      cleanup();
    };
  }, []);

  return (
    <main
      ref={mountRef}
      className="fixed inset-0 h-dvh w-screen overflow-hidden bg-[#241E19]"
      aria-label="SCORCH.io Arena"
    />
  );
}
