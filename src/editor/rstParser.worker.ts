import { parse } from '@react-rst/parser';

self.onmessage = (event: MessageEvent<string>) => {
  const result = parse(event.data, { idPrefix: 'markitty-rst-' });
  self.postMessage(result);
};
