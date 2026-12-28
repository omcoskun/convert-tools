// Reads the .d.ts files of the package with Babel's parser and compares values
// with the types they declare. Not a type checker: it knows the kinds of type
// that src/*.d.ts uses for results and stops at anything else, so that no
// declaration is passed over in silence. Calls are checked with a real compiler
// outside the repository.

import { readFileSync } from "node:fs";
import { parseSync } from "@babel/core";

const parsed = new Map();
/** Stands for any text or number among the literals of a union. */
const ANY = Symbol("any");

/** Exported values and types of a .d.ts file, re-exports followed. */
export function readDeclarations(url) {
  const key = String(url);
  if (parsed.has(key)) return parsed.get(key);
  const result = { values: new Map(), types: new Map() };
  parsed.set(key, result);
  const { program } = parseSync(readFileSync(url, "utf8"), {
    babelrc: false,
    configFile: false,
    filename: key,
    parserOpts: { plugins: [["typescript", { dts: true }]] },
  });
  const load = (source) => readDeclarations(new URL(source.value.replace(/\.js$/, ".d.ts"), url));
  const add = (map, name, node) => map.set(name, [...(map.get(name) ?? []), node]);
  for (const statement of program.body) {
    const declaration = statement.type === "ExportNamedDeclaration" && statement.declaration
      ? statement.declaration
      : statement;
    switch (declaration.type) {
      case "TSDeclareFunction":
      case "ClassDeclaration":
        add(result.values, declaration.id.name, declaration);
        break;
      case "VariableDeclaration":
        for (const { id } of declaration.declarations) add(result.values, id.name, id.typeAnnotation.typeAnnotation);
        break;
      case "TSInterfaceDeclaration":
      case "TSTypeAliasDeclaration":
        result.types.set(declaration.id.name, declaration);
        break;
      case "ImportDeclaration":
        break; // every imported name is exported by types.d.ts and found there
      case "ExportAllDeclaration": {
        const other = load(declaration.source);
        for (const [name, nodes] of other.values) result.values.set(name, nodes);
        for (const [name, node] of other.types) result.types.set(name, node);
        break;
      }
      case "ExportNamedDeclaration": {
        if (!declaration.source) break;
        const other = load(declaration.source);
        for (const { exported } of declaration.specifiers) {
          const { name } = exported;
          if (other.values.has(name)) result.values.set(name, other.values.get(name));
          else if (other.types.has(name)) result.types.set(name, other.types.get(name));
          else throw new Error(`${key}: ${declaration.source.value} does not export ${name}`);
        }
        break;
      }
      default:
        throw new Error(`${key}:${declaration.loc.start.line} ${declaration.type} is not supported`);
    }
  }
  return result;
}

/** Type parameters are bound to their arguments, defaults or constraints. */
function bind(declaration, args, scope) {
  const bound = new Map();
  (declaration.typeParameters?.params ?? []).forEach((parameter, index) => {
    const node = args[index] ?? parameter.default ?? parameter.constraint;
    bound.set(typeof parameter.name === "string" ? parameter.name : parameter.name.name, {
      node, scope: args[index] ? scope : { ...scope, bound: new Map(bound) },
    });
  });
  return { types: scope.types, bound };
}

/** Follows names to the type they stand for: [node, scope]. */
function resolve(node, scope) {
  if (node.type === "TSParenthesizedType") return resolve(node.typeAnnotation, scope);
  if (node.type === "TSConditionalType") {
    const allowed = new Set(literals(node.extendsType, scope));
    const values = literals(node.checkType, scope);
    // A union on the left is decided member by member.
    const some = values.some((value) => allowed.has(value)) && !values.every((value) => allowed.has(value));
    if (some || values.includes(ANY)) return [{ type: "Choice", types: [node.trueType, node.falseType].map((type) => ({ node: type, scope })) }, scope];
    return resolve(values.every((value) => allowed.has(value)) ? node.trueType : node.falseType, scope);
  }
  if (node.type === "TSIndexedAccessType") {
    const names = literals(node.indexType, scope);
    const members = membersOf(node.objectType, scope);
    const types = names.map((name) => members.get(name));
    if (types.length !== 1) return [{ type: "Choice", types }, scope];
    return resolve(types[0].node, types[0].scope);
  }
  if (node.type !== "TSTypeReference") return [node, scope];
  const { name } = node.typeName;
  if (scope.bound.has(name)) {
    const target = scope.bound.get(name);
    return resolve(target.node, target.scope);
  }
  const declaration = scope.types.get(name);
  if (!declaration) return [node, scope]; // Exclude and Readonly
  const inner = bind(declaration, node.typeParameters?.params ?? [], scope);
  return declaration.type === "TSTypeAliasDeclaration" ? resolve(declaration.typeAnnotation, inner) : [declaration, inner];
}

/** A type together with its scope, which a part of a union can bring along. */
const opened = (type, scope) => (type.node ? type : { node: type, scope });

/** Every string or number of a union of literals. */
export function literals(typeNode, outer) {
  const [node, scope] = resolve(typeNode, outer);
  switch (node.type) {
    case "TSStringKeyword":
    case "TSNumberKeyword":
      return [ANY];
    case "TSUnionType":
      return node.types.flatMap((type) => literals(type, scope));
    case "Choice":
      return node.types.flatMap((type) => literals(type.node, type.scope));
    case "TSTypeOperator":
      if (node.operator === "keyof") return [...membersOf(node.typeAnnotation, scope).keys()];
      break;
    case "TSLiteralType": {
      const { literal } = node;
      if (literal.type !== "TemplateLiteral") return [literal.value];
      return literal.expressions.reduce(
        (starts, type, index) => starts.flatMap((start) =>
          literals(type, scope).map((value) => (start === ANY || value === ANY ? ANY : start + value + literal.quasis[index + 1].value.cooked))),
        [literal.quasis[0].value.cooked],
      );
    }
    case "TSTypeReference":
      if (node.typeName.name === "Exclude") {
        const [all, without] = node.typeParameters.params.map((type) => literals(type, scope));
        return all.filter((value) => !without.includes(value));
      }
      break;
    default:
  }
  throw new Error(`${node.type} is not a union of literals`);
}

/** Members of an object type, inherited ones included. */
function membersOf(typeNode, outer) {
  const [node, scope] = resolve(typeNode, outer);
  if (node.type === "TSInterfaceDeclaration" || node.type === "TSTypeLiteral") {
    const members = new Map();
    for (const parent of node.extends ?? []) {
      const reference = { type: "TSTypeReference", typeName: parent.expression, typeParameters: parent.typeParameters };
      for (const [name, member] of membersOf(reference, scope)) members.set(name, member);
    }
    for (const { key, optional, readonly, typeAnnotation } of node.members ?? node.body.body) {
      members.set(key.name, { node: typeAnnotation.typeAnnotation, scope, optional: !!optional, readonly: !!readonly });
    }
    return members;
  }
  if (node.type === "TSIntersectionType") {
    return new Map(node.types.map((type) => opened(type, scope)).flatMap((part) => [...membersOf(part.node, part.scope)]));
  }
  if (node.type === "TSTypeReference" && node.typeName.name === "Readonly") {
    return new Map([...membersOf(node.typeParameters.params[0], scope)].map(([name, member]) => [name, { ...member, readonly: true }]));
  }
  throw new Error(`${node.type} has no members`);
}

const KEYWORDS = {
  TSStringKeyword: "string", TSNumberKeyword: "number", TSBooleanKeyword: "boolean", TSBigIntKeyword: "bigint",
  TSUndefinedKeyword: "undefined",
};

/**
 * Differences between a result and its declared type: a wrong type, a missing
 * or undeclared property, and `readonly` where the value is not frozen or the
 * other way round.
 */
export function mismatches(value, typeNode, outer, path = "result") {
  const [node, scope] = resolve(typeNode, outer);
  if (node.type in KEYWORDS) return typeof value === KEYWORDS[node.type] ? [] : [`${path}: ${typeof value}, declared ${KEYWORDS[node.type]}`];
  if (node.type === "TSNullKeyword") return value === null ? [] : [`${path}: not null`];
  if (node.type === "TSUnionType" || node.type === "Choice") {
    const attempts = node.types.map((type) => mismatches(value, type.node ?? type, type.scope ?? scope, path));
    return attempts.sort((a, b) => a.length - b.length)[0];
  }
  if (node.type === "TSIntersectionType") {
    // A union among the parts: each of its members with the other parts.
    const parts = node.types.map((type) => opened(type, scope));
    const resolved = parts.map((part) => resolve(part.node, part.scope));
    const index = resolved.findIndex(([part]) => part.type === "TSUnionType" || part.type === "Choice");
    if (index !== -1) {
      const [union, inner] = resolved[index];
      const choices = union.types.map((type) =>
        mismatches(value, { ...node, types: [opened(type, inner), ...parts.filter((_, i) => i !== index)] }, scope, path));
      return choices.sort((a, b) => a.length - b.length)[0];
    }
  }
  if (node.type === "TSFunctionType") return typeof value === "function" ? [] : [`${path}: not a function`];
  const list = node.type === "TSTypeOperator" && node.operator === "readonly" ? node.typeAnnotation : node;
  if (list.type === "TSArrayType") {
    if (!Array.isArray(value)) return [`${path}: not an array`];
    const frozen = Object.isFrozen(value) === (list !== node) ? [] : [`${path}: readonly and frozen disagree`];
    return [...frozen, ...value.flatMap((item, index) => mismatches(item, list.elementType, scope, `${path}[${index}]`))];
  }
  if (
    node.type === "TSLiteralType" || node.operator === "keyof" ||
    (node.type === "TSTypeReference" && node.typeName.name === "Exclude")
  ) return literals(node, scope).includes(value) ? [] : [`${path}: ${String(value)} is not declared`];
  if (value === null || typeof value !== "object") return [`${path}: ${String(value)}, declared an object`];
  const members = membersOf(node, scope);
  const found = Object.keys(value).filter((name) => !members.has(name)).map((name) => `${path}.${name} is not declared`);
  for (const [name, member] of members) {
    const at = `${path}.${name}`;
    if (!(name in value)) {
      if (!member.optional) found.push(`${at} is missing`);
      continue;
    }
    if (member.readonly !== Object.isFrozen(value)) found.push(`${at}: readonly and frozen disagree`);
    if (!(member.optional && value[name] === undefined)) found.push(...mismatches(value[name], member.node, member.scope, at));
  }
  return found;
}

/** The scope of a function: its type parameters stand for their constraints. */
export function scopeOf(declaration, types) {
  return bind(declaration, [], { types, bound: new Map() });
}
