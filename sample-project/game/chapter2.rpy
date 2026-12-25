## chapter2.rpy — 파일 간 label / jump 연결과 분기 플로우차트를 보여주는 두 번째 스크립트

label rooftop_scene:
    scene bg rooftop with fade
    play music "audio/bgm_rooftop.wav" fadein 1.0

    show eileen happy at left with dissolve
    show minsu smile at right with dissolve

    e "와, 여기 바람 정말 시원하다! 아래 운동장이 한눈에 보여."
    m "역시 방과 후에는 옥상이 최고지."

    jump chapter2_start

label chapter2_start:
    scene bg sunset with dissolve
    show eileen happy at center with dissolve

    e "어느새 하늘이 온통 주황빛으로 물들었어."
    e "이제 상단의 {b}분기 플로우차트{/b} 탭을 눌러 두 파일이 어떻게 연결되는지 확인해 봐!"

    if affinity >= 1:
        show eileen happy at center
        e "오늘 함께 옥상에 가줘서 고마워. 호감도가 {color=#f9a8d4}[affinity]{/color}만큼 올랐어!"
    else:
        show eileen sad at center
        e "조금 아쉽네. 다음엔 꼭 다른 선택지도 골라 봐!"

    "끝. 자유롭게 대사나 이미지를 수정하고, 상단 실행 버튼으로 실제 Ren'Py에서 확인해 보세요."
    return
