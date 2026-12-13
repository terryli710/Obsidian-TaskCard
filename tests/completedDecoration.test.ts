import { decorationValue } from '../src/editor/completedDecoration';

const style = (line: string, extra = {}) => ({
  color: 'rgb(90, 90, 90)',
  textDecorationColor: 'rgb(90, 90, 90)',
  textDecorationLine: line,
  textDecorationStyle: 'solid',
  textDecorationThickness: 'auto',
  ...extra
});

describe('theme decoration for finished tasks', () => {
  it('draws nothing when the theme removes the strike', () => {
    expect(decorationValue(style('none'))).toBe('none');
    expect(decorationValue(style(''))).toBe('none');
  });

  it('strikes each piece in its own ink when the theme sets no colour', () => {
    expect(decorationValue(style('line-through'))).toBe('line-through solid auto');
  });

  it('keeps a thickness, style and colour the theme chose', () => {
    const value = decorationValue(style('line-through', {
      textDecorationColor: 'rgb(255, 0, 0)',
      textDecorationStyle: 'wavy',
      textDecorationThickness: '2px'
    }));
    expect(value).toBe('line-through wavy 2px rgb(255, 0, 0)');
  });
});
