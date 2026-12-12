import { fileURLToPath } from 'node:url'
export default {resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}},test:{fileParallelism:false,testTimeout:30000,hookTimeout:120000}}
