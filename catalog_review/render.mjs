const tips={
  GENERIC_NAME:['名称缺少业务对象。补充指标、资源或场景。','Name the business entity or metric in the tool name.'],
  ABBREVIATIONS:['名称由短缩写组成。用常见业务词替换歧义缩写。','Expand ambiguous short abbreviations.'],
  NO_DESCRIPTION:['补充适用任务、限制和返回结果。','Describe the task, constraints and returned data.'],
  SHORT_DESCRIPTION:['描述较短。补充调用条件和返回字段。','Expand the short description with prerequisites and returned fields.'],
  OUTPUT_UNCLEAR:['描述中未识别出返回提示。写明返回值含义。','Add an explicit cue about what the tool returns.'],
  DEPRECATED:['描述含弃用提示。标明替代工具和迁移时间。','Confirm deprecation wording and name a replacement and migration date.'],
  READ_WRITE_CONFLICT:['只读注解与名称、描述或破坏性提示不一致。核查真实副作用。','Review side effects where a read-only hint conflicts with wording or another annotation.'],
  LONG_DESCRIPTION:['描述超过 1000 个字符。保留最短的适用场景与边界。','Description exceeds 1,000 characters. Keep essential scope and constraints.'],
  LARGE_SCHEMA:['Schema 超过 16 KiB。检查大段重复定义或枚举。','Schema exceeds 16 KiB. Check repeated definitions and large enumerations.'],
  COMPLEX_INPUT:['参数过多或嵌套深。按常用任务简化必填参数。','Reduce field count or nesting around common tasks.'],
  NO_FIELD_DESCRIPTION:['补充参数用途、可选值和示例。','Document accepted values and the purpose of this field.'],
  TYPE_UNCLEAR:['补充类型或可选分支。','Specify an input type or alternative branches.'],
  REQUIRED_DEFAULT:['必填参数同时声明默认值。说明调用方是否必须传入。','Explain whether callers must supply this required field with a default.'],
  DEFAULT_CONFLICT:['默认值与已声明约束冲突。校正其类型、范围或可选值。','Align the default with the declared type, range or allowed values.'],
  EMPTY_RANGE:['下界高于上界。调整该字段的约束。','Lower bound exceeds upper bound. Correct the field constraints.'],
  UNBOUNDED_INPUT:['数量参数缺少上限提示。写明单次查询限制。','State the maximum batch or query size.'],
  TIME_FORMAT:['时间参数缺少格式说明。约定日期格式、时区或时间戳精度。','Specify date format, timezone or timestamp precision.'],
  UNIT_UNCLEAR:['量值输入未识别到单位。标明单位和换算规则。','Document units and conversions for this quantity.'],
  ENUM_UNCLEAR:['类别参数未识别到选项约束。列出可用值或获取方式。','List the allowed categories or explain how to obtain them.'],
  LARGE_ENUM:['枚举至少有 64 项。评估按需搜索或分页。','At least 64 enum values. Consider lookup or pagination.'],
  SIMILAR_INPUTS:['两个参数像同一用途。给出差异和同时传入时的优先级。','Distinguish similar parameters and document precedence.'],
  NO_OUTPUT_SCHEMA:['考虑声明结构化输出，方便调用方解析。','Consider publishing a structured output contract.'],
  OPAQUE_OUTPUT:['没有展开输出字段。核对引用、组合分支和返回定义。','No output properties were expanded. Inspect references and branches.'],
  UNBOUNDED_LIST:['数组缺少长度上限且未识别到分页参数。补充范围或分页。','Consider bounding or paging this array. No limit or paging cue was found.'],
  WIDE_OUTPUT:['输出超过 50 个字段。评估摘要或按需字段筛选。','Over 50 output fields. Consider projection or summary views.'],
  MISSING_OUTPUT_UNIT:['量值输出未识别到单位。保留可随读数一起传递的单位。','Return units alongside numeric readings.'],
  MISSING_OUTPUT_TIME:['量值输出未识别到日期。补充数据时点。','Return the effective date or timestamp.'],
  MISSING_OUTPUT_SOURCE:['量值输出未识别到来源。注明数据出处。','Identify the data source for these readings.'],
  MIXED_STYLES:['工具目录混用多种命名方式。新增工具时统一约定。','Several naming styles occur. Choose a convention for future tools.'],
  NAME_OVERLAP:['去掉版本后名称相近。说明适用边界及版本差异。','Normalized names overlap. Explain when to use each version.'],
  DUPLICATE_DESCRIPTION:['两个工具描述相同。补充各自的适用场景。','Identical descriptions. Explain the distinct use cases.'],
  DESCRIPTION_OVERLAP:['描述词组重叠。写明两项任务的选择条件。','Descriptions overlap. Spell out the decision boundary.'],
  SIMILAR_BUT_DIFFERENT_EFFECTS:['相近描述对应不同只读提示。优先确认授权及写入影响。','Similar descriptions have different read-only hints. Review side effects first.']
}
const copy=(en,zh,eng)=>en?eng:zh
const row=items=>'| '+items.join(' | ')+' |'
function table(fields) {return [row(fields),row(fields.map(()=>'---'))]}
export function markdown(report,lang='zh') {
  const en=lang==='en',t=(zh,eng)=>copy(en,zh,eng),s=report.stats
  const lines=['# '+t('MCP 工具设计审查','MCP tool design review'),'',
    t(s.tools+' 个工具，比较 '+s.comparedPairs+' 对。约束冲突 '+s.constraints+' 项，设计提示 '+s.advisories+' 项，调用链候选 '+report.dependencies.length+' 条。',
      s.tools+' tools and '+s.comparedPairs+' pairs reviewed. '+s.constraints+' constraint conflicts, '+s.advisories+' design notes, '+report.dependencies.length+' potential dependencies.'),'',
    t('离线规则审查。位置编号按快照顺序，输入 I 和输出 O 分别按字段深度优先编号。','Offline rules. Tools follow snapshot order. Inputs (I) and outputs (O) use separate depth-first property indices.'),'',
    '## '+t('上下文体积','Context size'),'',
    t('描述共 '+s.descriptionChars+' 字符。输入和输出 Schema 共 '+s.schemaBytes+' 字节。压缩空白后的工具数组共 '+s.definitionBytes+' 个 UTF-8 字节。','Descriptions contain '+s.descriptionChars+' characters. Schemas use '+s.schemaBytes+' bytes. Compact tool array size is '+s.definitionBytes+' UTF-8 bytes.'),'',
    t('按平均每 Token 4 字节或 2 字节估算，分别约为 '+s.tokenScenarios.fourBytes+' 或 '+s.tokenScenarios.twoBytes+' Token。实际用量取决于分词器与客户端拼装方式。','At 4 or 2 bytes per token, the respective estimates are '+s.tokenScenarios.fourBytes+' and '+s.tokenScenarios.twoBytes+' tokens. Actual usage depends on tokenization and client formatting.'),'',
    ...table(t(['工具','描述字符','输入字段','输出字段','Schema 字节','定义字节'],['Tool','Description chars','Inputs','Outputs','Schema bytes','Definition bytes']))]
  for(const x of report.inventory)lines.push(row([x.id,x.descriptionChars,x.inputFields,x.outputFields,x.schemaBytes,x.definitionBytes]))
  for(const kind of ['CONSTRAINT','ADVISORY']) {
    const list=report.findings.filter(x=>x.kind===kind)
    lines.push('','## '+(kind==='CONSTRAINT'?t('可直接核对的约束冲突','Constraint conflicts'):t('可用性风险与建议','Usability review')),'')
    if(!list.length){lines.push(t('本组没有触发项。','No matching rules.'));continue}
    lines.push(...table(t(['位置','规则','复核建议'],['Location','Rule','Review action'])))
    for(const f of list) {
      const where=[f.tool,f.field,f.otherTool,f.otherField].filter(Boolean).join(' · ')||t('目录','Catalog')
      lines.push(row([where,f.rule+(f.similarity!==undefined?' ('+f.similarity+'%)':''),tips[f.rule][en?1:0]]))
    }
  }
  lines.push('','## '+t('调用链候选','Potential call chains'),'')
  if(!report.dependencies.length)lines.push(t('未识别出符合规则的链路。','No candidate matched the rules.'))
  for(const d of report.dependencies)lines.push('- '+d.from+' '+d.output+' → '+d.to+' '+d.input+' · '+(d.basis==='NAMED_SOURCE'?
    t('下游描述提到上游工具','The consumer mentions the source tool'):t('匹配必填标识和唯一候选来源','Required identifier matches one possible source')))
  lines.push('','## '+t('实际调用复核','Follow-up tests'),'',
    t('- 用同一意图的不同问法核对工具选择。相似百分比只衡量词组重叠。','- Test tool choice with paraphrases. Similarity measures lexical overlap only.'),
    t('- 对照默认值、省略参数、边界时间及不同单位，检查实际响应和错误恢复。','- Exercise omitted defaults, time boundaries, unit conversions and error recovery.'),
    t('- 复测候选调用链，确认标识能传递到下一步。静态结果不判定协议合规性。','- Replay candidate chains and check identifier flow. These rules do not determine protocol conformance.'),'')
  return lines.join('\n')
}
