import { TemplateCompatibilityPolicy } from './template-compatibility.policy';

describe('TemplateCompatibilityPolicy', () => {
  it('should return each invalid slot id only once', () => {
    expect(
      TemplateCompatibilityPolicy.getInvalidSlotIds([1, 2, 2, 3], [1, 3]),
    ).toEqual([2]);
  });
});
