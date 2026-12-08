import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Build output is one static dist/index.html with CSS and JS inlined: no runtime deps, opens from file://.
// Unminified on purpose so the shipped page stays readable (and class names survive for debugging).
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { minify: false, target: 'es2022' },
});
