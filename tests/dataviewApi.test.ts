import { getDataviewApi } from '../src/utils/dataviewApi';

describe('getDataviewApi', () => {
  afterEach(() => {
    delete (window as any).DataviewAPI;
  });

  it('reads the API from the dataview plugin when an app is given', () => {
    const api = { index: { initialized: true } };
    const app: any = { plugins: { plugins: { dataview: { api } } } };
    expect(getDataviewApi(app)).toBe(api);
  });

  it('returns undefined when the app has no dataview plugin', () => {
    const app: any = { plugins: { plugins: {} } };
    expect(getDataviewApi(app)).toBeUndefined();
  });

  it('falls back to window.DataviewAPI without an app', () => {
    const api = { tag: 'global' };
    (window as any).DataviewAPI = api;
    expect(getDataviewApi()).toBe(api);
  });

  it('returns undefined without an app when no global API exists', () => {
    expect(getDataviewApi()).toBeUndefined();
  });
});
