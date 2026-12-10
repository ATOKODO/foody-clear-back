import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseApiUrl } from './api';
import { createFoodyMcpServer } from './server';

async function main() {
  const apiUrl = parseApiUrl(process.env.FOODY_CLEAR_API_URL);
  const readOnly = process.env.FOODY_CLEAR_MCP_READ_ONLY ?? 'false';
  if (readOnly !== 'true' && readOnly !== 'false') {
    throw new Error('FOODY_CLEAR_MCP_READ_ONLY must be true or false.');
  }

  const server = createFoodyMcpServer(apiUrl, readOnly === 'true');
  await server.connect(new StdioServerTransport());
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Foody Clear MCP failed to start.',
  );
  process.exitCode = 1;
});
