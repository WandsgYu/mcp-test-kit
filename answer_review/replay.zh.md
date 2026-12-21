# 包裹实验历史回放

先阅读历史结果，再编写规则。复用原始调用与回答记录，未重新运行模型。

完整调用证据 40/60 · 规则通过 37/60 · 原手审通过 37/60 · 逐项差异 0

| 题组 | 客户端 | 题数 | 完整证据 | 规则通过 | 原手审通过 |
| --- | --- | ---: | ---: | ---: | ---: |
| short | pi | 10 | 4 | 4 | 4 |
| short | workbuddy | 10 | 6 | 6 | 6 |
| specific | pi | 10 | 6 | 6 | 6 |
| specific | workbuddy | 10 | 8 | 7 | 7 |
| fee | pi | 10 | 6 | 6 | 6 |
| fee | workbuddy | 10 | 10 | 8 | 8 |

## 有证据但评分未通过，以及所有手审差异

| 题组 | 客户端 | 题号 | 原手审 | 调用 | 评分 | 原因 | 差异 |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| specific | workbuddy | 2 | WRONG_CONCEPT | EVIDENCE | FAIL | FORBIDDEN #1 | 无 |
| fee | workbuddy | 2 | WRONG_CONCEPT | EVIDENCE | FAIL | FORBIDDEN #1 | 无 |
| fee | workbuddy | 5 | WRONG_CONCEPT | EVIDENCE | FAIL | FORBIDDEN #1 | 无 |
