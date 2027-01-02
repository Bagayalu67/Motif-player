/**
 * 小型文件工具：原子写入（先写临时文件再 rename），避免进程崩溃或强制退出时留下半截 JSON。
 */
const fs = require('fs');

function writeFileAtomicSync(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch (err) {
      /* ignore */
    }
    throw e;
  }
}

module.exports = { writeFileAtomicSync };
