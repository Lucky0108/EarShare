#!/usr/bin/env node
// Test double for ffmpeg: copies the -i input to the output path (the last argument).
import { copyFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (args[0] === '-version') { console.log('ffmpeg version fake'); process.exit(0) }
copyFileSync(args[args.indexOf('-i') + 1], args[args.length - 1])
