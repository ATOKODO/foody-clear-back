import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiForCall, FoodyApi } from './api';

type ToolOptions = {
  effect?: 'write' | 'destructive';
  external?: boolean;
};

export type RegisterTool = ReturnType<typeof toolRegistrar>;

export function toolRegistrar(
  server: McpServer,
  baseUrl: URL,
  readOnly: boolean,
) {
  return function register<Schema extends z.ZodObject>(
    name: string,
    description: string,
    inputSchema: Schema,
    run: (input: z.output<Schema>, api: FoodyApi) => Promise<unknown>,
    { effect, external }: ToolOptions = {},
  ) {
    if (readOnly && effect) return;

    server.registerTool<z.ZodObject, z.ZodObject>(
      `foody_${name}`,
      {
        description,
        inputSchema,
        outputSchema: z.object({ data: z.json() }),
        annotations: {
          readOnlyHint: !effect,
          destructiveHint: effect === 'destructive',
          openWorldHint: external ?? false,
        },
      },
      async (input, { signal }) => {
        // The SDK validates and parses the supplied schema before calling this handler.
        const data = await run(
          input as z.output<Schema>,
          apiForCall(baseUrl, signal),
        );
        const result = { data };
        return {
          structuredContent: result,
          content: [{ type: 'text', text: JSON.stringify(result) }],
        };
      },
    );
  };
}
