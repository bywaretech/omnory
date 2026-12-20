import { AppError } from './errors.ts';

export type Params = Record<string, string>;
export type Handler<C> = (ctx: C, params: Params) => Promise<void>;

export interface Route<C> {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  name: string;
  handler: Handler<C>;
}

const PARAMS: Record<string, string> = {
  vaultId: '[0-9a-f-]{36}',
  deviceId: '[0-9a-f-]{36}',
  key: '[0-9a-f]{64}',
  provider: '[a-z]{2,16}',
  token: '[0-9a-f-]{36}',
  uploadId: '[0-9a-f-]{36}',
  part: '[0-9]{1,5}',
};

export class Router<C> {
  private readonly routes: (Route<C> & { regex: RegExp; names: string[] })[] = [];

  add(...routes: Route<C>[]): this {
    for (const route of routes) {
      const names: string[] = [];
      const source = route.path.replace(/:([a-zA-Z]+)/g, (_, name: string) => {
        names.push(name);
        return `(${PARAMS[name] ?? '[^/]+'})`;
      });
      this.routes.push({ ...route, names, regex: new RegExp(`^${source}$`) });
    }
    return this;
  }

  match(method: string, path: string): { route: Route<C>; params: Params } | null {
    let pathMatched = false;
    for (const route of this.routes) {
      const match = route.regex.exec(path);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params: Params = {};
      route.names.forEach((name, i) => (params[name] = match[i + 1]!));
      return { route, params };
    }
    if (pathMatched) throw new AppError(405, 'method_not_allowed');
    return null;
  }
}
