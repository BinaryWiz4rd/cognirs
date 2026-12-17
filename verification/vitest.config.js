import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['verification/*.sim.js'], fileParallelism: false } });