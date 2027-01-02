const { parseByteRange } = require('../lib/http-range.cjs');

describe('parseByteRange', () => {
  it('解析闭区间 bytes=0-99', () => {
    expect(parseByteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
  });

  it('解析开区间 bytes=500-（到文件末尾）', () => {
    expect(parseByteRange('bytes=500-', 1000)).toEqual({ start: 500, end: 999 });
  });

  it('解析后缀区间 bytes=-200', () => {
    expect(parseByteRange('bytes=-200', 1000)).toEqual({ start: 800, end: 999 });
  });

  it('结束位置超过文件大小时夹紧到末尾', () => {
    expect(parseByteRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
  });

  it('起始位置超出文件大小返回 null（416）', () => {
    expect(parseByteRange('bytes=1000-', 1000)).toBeNull();
  });

  it('起始位置大于结束位置返回 null', () => {
    expect(parseByteRange('bytes=300-200', 1000)).toBeNull();
  });

  it('非法格式返回 null', () => {
    expect(parseByteRange('items=0-10', 1000)).toBeNull();
    expect(parseByteRange('bytes=abc-def', 1000)).toBeNull();
    expect(parseByteRange('bytes=0-10,20-30', 1000)).toBeNull();
    expect(parseByteRange('', 1000)).toBeNull();
  });

  it('空文件或非法大小返回 null', () => {
    expect(parseByteRange('bytes=0-0', 0)).toBeNull();
    expect(parseByteRange('bytes=0-0', -5)).toBeNull();
    expect(parseByteRange('bytes=-0', 1000)).toBeNull();
  });
});
