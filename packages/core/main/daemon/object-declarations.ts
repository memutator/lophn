import type { ObjectDeclarations } from "../../object-graph/declare.ts";

// object 사이의 참조와 수명 선언을 모으는 목록이다. 선언은 module마다의 `objects.ts`가 값으로 내고, object graph가 feature
// module을 import하지 않도록 조립이 여기서 모아 넘긴다. writer Worker의 팀 등록 bundle과 main thread가 같은 목록을 읽는다.
// 항목은 값이거나, module이 혼자 만들 수 없는 것(core main이 꽂는 조회)을 받는 factory의 부름이다
// (예: `agentObjects({ directory: agentDirectory })`). file에 사는 kind는 늘 그 file을 읽는 것을 닫아 쥔 factory로 선언한다.
export const OBJECT_DECLARATIONS: readonly ObjectDeclarations[] = [];
