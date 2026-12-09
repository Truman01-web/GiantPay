const text=(value)=>typeof value==='string'?value:String(value??'');

function messageAndStack(assertion){
  const failures=Array.isArray(assertion.failureMessages)?assertion.failureMessages.filter(Boolean):[];
  const details=Array.isArray(assertion.failureDetails)?assertion.failureDetails:[];
  const combined=failures.length?failures.map(text).join('\n'):details.map((detail)=>text(detail?.stack??detail?.message??detail)).join('\n');
  if(!combined)return{message:'No failure message was recorded.',stack:''};
  const lines=combined.split(/\r?\n/),stackAt=lines.findIndex((line,index)=>index>0&&/^\s*(at |Caused by:)/.test(line));
  return stackAt<0?{message:combined,stack:''}:{message:lines.slice(0,stackAt).join('\n'),stack:lines.slice(stackAt).join('\n')};
}

export function formatVitestFailureReport(summary,stdout='',stderr=''){
  const lines=['Vitest failed.'];let count=0;
  if(summary)lines.push(`Summary: ${summary.numPassedTests??'unknown'} passed, ${summary.numFailedTests??'unknown'} failed, ${summary.numPendingTests??'unknown'} pending across ${summary.numTotalTestSuites??'unknown'} suites.`);
  for(const file of summary?.testResults??[]){
    let fileFailures=0;
    for(const assertion of file?.assertionResults??[]){
      if(assertion?.status!=='failed')continue;count++;
      fileFailures++;
      const failure=messageAndStack(assertion),fullName=assertion.fullName??[...(assertion.ancestorTitles??[]),assertion.title].filter(Boolean).join(' > ');
      lines.push('',`Failed test ${count}:`,`File: ${file.name??file.filepath??'Unknown test file'}`,`Test: ${fullName||'Unknown test'}`,`Failure: ${failure.message}`);
      if(failure.stack)lines.push(`Stack:\n${failure.stack}`);
    }
    if(file?.status==='failed'&&!fileFailures){
      const candidates=[file.message,file.failureMessage,file.testExecError?.stack,file.testExecError?.message,file.testExecError,...(file.failureMessages??[])];
      const detail=candidates.find(value=>typeof value==='string'&&value.trim())??candidates.find(Boolean)??JSON.stringify(file);
      lines.push('',`Failed test suite: ${file.name??file.filepath??'Unknown test file'}`,`Failure: ${text(detail).slice(0,12000)}`);
      count++;
    }
  }
  if(count===0)lines.push('No failed assertion details were present in the JSON report.');
  lines.push('','Captured stdout:',stdout||'(empty)','', 'Captured stderr:',stderr||'(empty)');
  return lines.join('\n');
}
