import { describe, expect, it } from "vitest";
import { parseLogLocation } from "./logLocation";

const WIN = "C:\\Users\\me\\My Games\\demo\\game";

describe("parseLogLocation", () => {
  it.each([
    ['File "game/script.rpy", line 12: expected statement.', "script.rpy", 12],
    ['  File "game/챕터 1.rpy", line 5, in script', "챕터 1.rpy", 5],
    ['  File "game/act 1/intro.rpyc", line 7, in script call', "act 1/intro.rpy", 7],
    ["game/script.rpy:12 The image named 'x' was not declared.", "script.rpy", 12],
    ["game/챕터1.rpy:3", "챕터1.rpy", 3],
    ["game/챕터 1.rpy:3", "챕터 1.rpy", 3],
    ["game/챕터_a.rpy:9", "챕터_a.rpy", 9],
    ["오류: game/act 1/intro.rpy:7 문법 오류", "act 1/intro.rpy", 7],
    ["game\\sub\\x.rpy:4", "sub/x.rpy", 4],
    ["1장.rpy:8", "1장.rpy", 8],
  ])("%s", (line, path, num) => {
    expect(parseLogLocation(line, WIN)).toEqual({ path, line: num });
  });

  it("converts absolute paths inside the project", () => {
    expect(parseLogLocation("C:\\Users\\me\\My Games\\demo\\game\\x.rpy:4", WIN)).toEqual({ path: "x.rpy", line: 4 });
    expect(parseLogLocation('File "c:/users/me/my games/demo/game/장 1/x.rpy", line 4', `\\\\?\\${WIN}`)).toEqual({
      path: "장 1/x.rpy",
      line: 4,
    });
    expect(parseLogLocation("error at /home/me/my game/game/x y.rpy:4", "/home/me/my game/game")).toEqual({
      path: "x y.rpy",
      line: 4,
    });
  });

  it("ignores files outside the project", () => {
    expect(parseLogLocation("D:\\other\\game\\x.rpy:4", WIN)).toBeNull();
    expect(parseLogLocation("C:\\Users\\me\\My Games\\demo\\game\\x.rpy:4", null)).toBeNull();
    expect(parseLogLocation("/home/me/my other/game/x.rpy:4", "/home/me/demo/game")).toBeNull();
    expect(parseLogLocation('File "renpy/common/00start.rpy", line 3', WIN)).toBeNull();
    expect(parseLogLocation("game/../../x.rpy:4", WIN)).toBeNull();
    expect(parseLogLocation("Ren'Py 8.6.2 started", WIN)).toBeNull();
  });

  it("takes the first location of the project on the line", () => {
    expect(parseLogLocation("game/a.rpy:3 and game/b.rpy:5", WIN)).toEqual({ path: "a.rpy", line: 3 });
    expect(parseLogLocation("renpy/common/a.rpy:3 from game/b 1.rpy:5", WIN)).toEqual({ path: "b 1.rpy", line: 5 });
  });
});
