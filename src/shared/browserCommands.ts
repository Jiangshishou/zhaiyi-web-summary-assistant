// 浮窗开关这条快捷键挂在 Chrome 的保留命令名 _execute_action 上：它只触发 action.onClicked，
// 与点击工具栏图标是同一条路径——两者本来就是同一个开关，不需要第二条命令，
// 换命令名还会把用户已经绑好的键位丢掉。
// 面板设置页按这个名字读绑定值；清单里的字面量由 tests/build.test.ts 的构建期断言钉住。
export const SUMMARY_SHORTCUT_COMMAND = "_execute_action";
