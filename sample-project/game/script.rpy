## script.rpy — Ren'Py Studio 학습 및 테스트용 한국어 샘플 시나리오
## 주석(#)과 Python 코드($, if)는 GUI에서 대사를 수정해도 원본 그대로 보존됩니다.

# 캐릭터 정의: 변수명 = Character("표시 이름", color="색상", image="이미지 태그")
define e = Character("에일린", color="#a5b4fc", image="eileen")
define m = Character("민수", color="#67e8f9", image="minsu")

# 기본 변수 선언 (게임 시작 시 초기화)
default affinity = 0
default visited_rooftop = False

label start:
    # 배경 전환 및 BGM 재생
    scene bg classroom with fade
    play music "audio/bgm_morning.wav" fadein 1.0

    "오후 4시, 노을이 스며들기 시작한 교실 창가에 바람이 불어왔다."

    # 캐릭터 등장 (left / center / right 위치 지정 가능)
    show eileen happy at left with dissolve
    play sound "audio/sfx_chime.wav"

    e "안녕! 오늘 방과 후에 시간이 좀 있어?"
    e "{b}Ren'Py Studio{/b}의 샘플 프로젝트에 잘 왔어. 왼쪽의 블록을 클릭하거나 오른쪽 인스펙터에서 대사를 고쳐 봐!"

    show minsu neutral at right with dissolve
    m "어, 벌써 수업 끝났네. {color=#67e8f9}옥상{/color}에 올라갈까, 아니면 교실에 남을까?"

    show eileen surprised at left
    e "어디로 갈지 지금 선택해 보자."

    # 선택지 분기 (menu)
    menu:
        "옥상으로 올라가 바람을 쐰다":
            $ affinity += 1
            $ visited_rooftop = True
            jump rooftop_scene

        "교실에서 에일린과 더 이야기한다":
            jump classroom_talk

        "에일린의 짧은 도움말 듣기 (call/return)":
            call quick_tip
            jump classroom_talk

label classroom_talk:
    scene bg classroom with dissolve
    show eileen happy at center with dissolve

    e "교실에 남는 것도 좋지. 사실 조용할 때가 제일 집중이 잘 되거든."

    if visited_rooftop:
        e "아까 옥상에서도 봤지만, 오늘은 정말 기분 좋은 날이야."
    else:
        e "다음에는 옥상 노을도 꼭 같이 보러 가자!"

    jump chapter2_start

label quick_tip:
    show eileen happy at center with dissolve
    e "잠깐 알려줄게! {b}jump{/b}는 다른 라벨로 완전히 이동하지만, {b}call{/b}은 돌아올 위치를 기억해."
    e "{i}return{/i}을 만나면 방금 호출한 곳 바로 다음 줄로 되돌아가!"
    return
