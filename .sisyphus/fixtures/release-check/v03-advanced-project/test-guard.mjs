import { guard } from './src/guard.js';
if (!guard('safe')) throw new Error('expected safe');
if (guard('unsafe')) throw new Error('expected unsafe rejection');
