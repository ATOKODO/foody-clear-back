import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCatalogTools } from './catalog';
import { registerMealPrepTools } from './meal-prep';
import { registerPlanningTools } from './planning';
import { registerShoppingTools } from './shopping';
import { toolRegistrar } from './tool';

export function createFoodyMcpServer(apiUrl: URL, readOnly = false) {
  const server = new McpServer(
    { name: 'foody-clear', version: '1.0.0' },
    {
      instructions: [
        'Use Foody Clear to manage the catalog, stock, shopping, meals, planning, and daily food tracking.',
        'Use search and list tools to look up IDs. Paged results include total and nextOffset.',
        'Days use the user’s local calendar date. Supply a time zone for reads when relevant.',
        'Consumption can deduct stock and converting checked shopping items can add stock. Read the current state before retrying a write after a connection error.',
      ].join(' '),
    },
  );
  const register = toolRegistrar(server, apiUrl, readOnly);
  registerCatalogTools(register);
  registerShoppingTools(register);
  registerMealPrepTools(register);
  registerPlanningTools(register);
  return server;
}
