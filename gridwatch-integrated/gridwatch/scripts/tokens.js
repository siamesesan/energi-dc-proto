import {randomBytes} from 'node:crypto';
for(const name of ['DEVICE_TOKEN','SESSION_SECRET'])console.log(`${name}=${randomBytes(24).toString('hex')}`);
