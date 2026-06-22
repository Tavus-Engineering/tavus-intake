export interface RouteRequest {
  method: string;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
}
export interface RouteResponse {
  status: number;
  body: unknown;
}
export type RouteHandler = (req: RouteRequest) => Promise<RouteResponse>;
