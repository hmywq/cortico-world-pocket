import {readFileSync} from 'node:fs'
const subject=readFileSync(process.argv[2],'utf8').split(/\r?\n/)[0]
if(!/^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9-]+\))?!?: (?=.{1,94}$)(?=.*[\u3400-\u9fff]).+$/u.test(subject)){
  console.error('请使用规范提交标题，例如 feat(notes): 支持中文双字检索')
  process.exitCode=1
}
