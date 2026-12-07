declare module "swagger-ui-dist/swagger-ui.css";

declare module "swagger-ui-dist/swagger-ui-es-bundle" {
  export interface SwaggerUIOptions {
    domNode?: HTMLElement | null;
    dom_id?: string;
    url?: string;
    spec?: Record<string, unknown>;
    docExpansion?: "list" | "full" | "none";
    defaultModelsExpandDepth?: number;
    displayRequestDuration?: boolean;
    filter?: boolean | string;
    persistAuthorization?: boolean;
    tryItOutEnabled?: boolean;
    withCredentials?: boolean;
    requestInterceptor?: (req: Record<string, unknown>) => Record<string, unknown>;
  }

  type SwaggerUIBundleFn = (options: SwaggerUIOptions) => unknown;
  const SwaggerUIBundle: SwaggerUIBundleFn;
  export default SwaggerUIBundle;
}
