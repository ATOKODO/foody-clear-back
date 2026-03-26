export interface PlanningReadModelPort {
  getInputDay(dateLocal: string, timezone?: string): Promise<unknown>;
  getInputWeek(startDateLocal: string, timezone?: string): Promise<unknown>;
  getInputMonth(dateLocal: string, timezone?: string): Promise<unknown>;
}

export const PLANNING_READ_MODEL_PORT = Symbol('PLANNING_READ_MODEL_PORT');
