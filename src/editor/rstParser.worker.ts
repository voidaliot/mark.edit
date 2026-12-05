import { parseRst } from './parseRst';

self.onmessage = (event: MessageEvent<string>) => {
  const result = parseRst(event.data);
  self.postMessage(result);
};
