import {rehearse} from './run.mjs'
rehearse().catch(()=>{console.error('Local rehearsal requires macOS, Node 24 and the fixed synthetic fixture.');process.exitCode=2})
