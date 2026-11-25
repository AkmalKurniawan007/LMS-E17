'use strict';
const policy=require('./security-context.cjs');
module.exports=function({stage}){
 const tests=[['captured platform',policy.production,false],['fixture',policy.fixture,false]];
 for(const mutation of ['unknown CREATE','grant option','wrong owner','extra EXECUTE','extra TRUNCATE']){
 const c=structuredClone(policy.production);
 if(mutation==='unknown CREATE')c.schemas[0].acl.push({grantee:'pg_read_all_data',grantor:c.schemas[0].owner,privilege:'CREATE',grantable:false});
 if(mutation==='grant option')c.schemas[0].acl[0].grantable=true;
 if(mutation==='wrong owner')c.schemas[0].owner='authenticated';
 if(mutation.startsWith('extra'))c.defaults.push({creator:'postgres',schema:'public',type:mutation.endsWith('EXECUTE')?'f':'r',grantee:'pg_read_all_data',grantor:'postgres',privilege:mutation.split(' ')[1],grantable:false});
 tests.push([mutation,c,true]);
 }
 stage('round2 shared SQL policy metadata compatibility',tests.map(([label,c,bad])=>`DO $$ BEGIN IF (${policy.violation(policy.literal(c))}) IS DISTINCT FROM ${bad} THEN RAISE EXCEPTION 'policy mismatch: ${label}'; END IF; RAISE NOTICE 'PASS shared emitted SQL policy: ${label}'; END $$;`).join('\n'));
};
