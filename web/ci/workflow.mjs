// Only the enumerated choices and a fixed public commit enter the YAML.
export const ref='15cfa1194744abc01984dbaa5eb1efcd32d6a7fc'
export const systems=['windows-latest','macos-latest','ubuntu-latest']
export const clients=['codex','claude','pi','workbuddy','sdk']
function selection(values,known){
 if(!Array.isArray(values)||!values.length||new Set(values).size!==values.length||values.some(v=>!known.includes(v)))throw Error('SELECTION')
 return values.join(', ')
}
export function scope({os,selected,pages,size}){
 const groups=selection(os,systems),tools=selection(selected,clients)
 if(!Number.isSafeInteger(size)||size<1||size>3||!Number.isSafeInteger(pages)||pages<1||pages>20)throw Error('SCOPE')
 const jobs=os.length*selected.length
 return {groups,tools,jobs,calls:jobs*size,posts:jobs*(2+pages+size*(1+pages))}
}
export function generate(template,options){
 const {groups,tools}=scope(options)
 const text=template.replaceAll('@SYSTEMS@',groups).replaceAll('@CLIENTS@',tools).replaceAll('@PAGES@',String(options.pages)).replaceAll('@SIZE@',String(options.size)).replaceAll('@REF@',ref)
 if(/@[A-Z]+@/.test(text)||!text.startsWith('name: MCP client acceptance\n'))throw Error('TEMPLATE')
 return text
}
